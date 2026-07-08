import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { MODELS, RUNS_DIR } from "../config.js";
import { anthropicCall } from "../llm/anthropic.js";
import { WRITER_TOOLS, executeFileTool, safePath, projectDir } from "./tools.js";
import { critique } from "./critic.js";
import { commitWorkspace } from "./vcs.js";
import { buildSystemPrompt, buildOpeningMessage, SessionType } from "./sessions.js";

export interface SessionOpts {
  project: string;
  sessionType: SessionType;
  goal?: string; // for sessionType "free"
  model?: string;
  maxTurns?: number;
  webSearch?: boolean;
}

export interface SessionReport {
  project: string;
  sessionType: string;
  model: string;
  turns: number;
  endedBy: "end_session" | "end_turn" | "max_turns" | "refusal";
  handoff?: string;
  transcriptPath: string;
}

// allowed_callers: ["direct"] disables dynamic filtering (code-execution-backed), which
// doesn't mix reliably with client tools in the same loop (container_id errors).
const WEB_SEARCH_TOOL = {
  type: "web_search_20260209",
  name: "web_search",
  max_uses: 8,
  allowed_callers: ["direct"],
};

export async function runSession(opts: SessionOpts): Promise<SessionReport> {
  const model = opts.model ?? MODELS.writer;
  const maxTurns = opts.maxTurns ?? 30;
  const system = buildSystemPrompt(opts.project, opts.sessionType, opts.goal);
  const tools: any[] = [...WRITER_TOOLS];
  if (opts.webSearch ?? true) tools.push(WEB_SEARCH_TOOL);

  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: buildOpeningMessage(opts.project) },
  ];

  let endedBy: SessionReport["endedBy"] = "max_turns";
  let handoff: string | undefined;
  let turns = 0;
  // Server tools (web_search) can run in a code-execution container; when a turn
  // pauses with pending server tool uses, the continuation must reference it.
  let containerId: string | undefined;

  console.log(`[session] ${opts.project}/${opts.sessionType} on ${model}, max ${maxTurns} turns`);

  outer: while (turns < maxTurns) {
    turns++;
    const response = await anthropicCall({
      model,
      system,
      messages,
      tools,
      maxTokens: 16000,
      thinking: "adaptive",
      purpose: `writer:${opts.sessionType}`,
      cacheLast: true,
      container: containerId,
    });
    containerId = (response as any).container?.id ?? containerId;

    // Log writer's visible text for the operator
    for (const block of response.content) {
      if (block.type === "text" && block.text.trim()) {
        console.log(`\n[writer] ${block.text.slice(0, 600)}${block.text.length > 600 ? "…" : ""}`);
      }
    }

    messages.push({ role: "assistant", content: response.content });

    if (response.stop_reason === "refusal") {
      console.error("[session] model refused; aborting session");
      endedBy = "refusal";
      break;
    }

    if (response.stop_reason === "pause_turn") {
      continue; // server-side tool loop pause; re-send to resume
    }

    if (response.stop_reason !== "tool_use") {
      // end_turn without end_session — accept it as a soft finish
      endedBy = "end_turn";
      break;
    }

    const toolUses = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    const results: Anthropic.ToolResultBlockParam[] = [];
    const mutatedPaths: string[] = [];
    for (const tu of toolUses) {
      const input: any = tu.input;
      let result: string;
      try {
        if (tu.name === "request_feedback") {
          const p = safePath(opts.project, input.path);
          if (!fs.existsSync(p)) {
            result = `ERROR: file not found: ${input.path}`;
          } else {
            console.log(`[session] critic reading ${input.path}…`);
            result = await critique(fs.readFileSync(p, "utf8"), input.note);
            // archive the critique
            const fbDir = path.join(projectDir(opts.project), "feedback");
            fs.mkdirSync(fbDir, { recursive: true });
            const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
            fs.writeFileSync(path.join(fbDir, `critic-${stamp}.md`), `# Reader feedback on ${input.path}\n\n${result}`);
          }
        } else if (tu.name === "submit_harness_feedback") {
          const fbFile = path.join(RUNS_DIR, "agent-feedback.md");
          fs.mkdirSync(RUNS_DIR, { recursive: true });
          fs.appendFileSync(
            fbFile,
            `\n\n## ${new Date().toISOString().slice(0, 16)} — ${opts.project}/${opts.sessionType} (${model})\n${input.observations}`
          );
          result = "Feedback recorded. Thank you.";
        } else if (tu.name === "end_session") {
          handoff = input.summary;
          const handoffPath = safePath(opts.project, "notes/handoff.md");
          fs.mkdirSync(path.dirname(handoffPath), { recursive: true });
          const stamp = new Date().toISOString().slice(0, 16);
          fs.appendFileSync(handoffPath, `\n\n## ${stamp} — ${opts.sessionType}\n${input.summary}`);
          result = "Session ended. Handoff saved.";
        } else {
          result = executeFileTool(opts.project, tu.name, input);
          const preview = String(input.path ?? "");
          console.log(`[tool] ${tu.name} ${preview}`.trim());
          if ((tu.name === "write_file" || tu.name === "edit_file") && !result.startsWith("ERROR")) {
            mutatedPaths.push(input.path);
          }
        }
      } catch (err: any) {
        result = `ERROR: ${err.message}`;
      }
      results.push({ type: "tool_result", tool_use_id: tu.id, content: result });
    }
    messages.push({ role: "user", content: results });

    if (mutatedPaths.length || handoff !== undefined) {
      const what = mutatedPaths.length ? mutatedPaths.join(", ") : "handoff";
      commitWorkspace(`${opts.project}/${opts.sessionType} turn ${turns}: ${what.slice(0, 200)}`);
    }

    if (handoff !== undefined) {
      endedBy = "end_session";
      break outer;
    }
  }

  fs.mkdirSync(RUNS_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const transcriptPath = path.join(RUNS_DIR, `session-${stamp}-${opts.project}-${opts.sessionType}.json`);
  fs.writeFileSync(
    transcriptPath,
    JSON.stringify({ opts: { ...opts, model }, endedBy, turns, handoff, messages }, null, 2)
  );

  console.log(`\n[session] done: ${endedBy} after ${turns} turns. Transcript: ${path.basename(transcriptPath)}`);
  return { project: opts.project, sessionType: opts.sessionType, model, turns, endedBy, handoff, transcriptPath };
}
