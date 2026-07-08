import fs from "node:fs";
import path from "node:path";
import { WORKSPACE_DIR } from "../config.js";

export function projectDir(project: string): string {
  const dir = path.join(WORKSPACE_DIR, project);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Resolve a writer-supplied path inside the project dir; reject escapes. */
export function safePath(project: string, p: string): string {
  const base = projectDir(project);
  const resolved = path.resolve(base, p);
  if (!resolved.startsWith(base + path.sep) && resolved !== base) {
    throw new Error(`Path escapes workspace: ${p}`);
  }
  return resolved;
}

export function fileTree(project: string): string {
  const base = projectDir(project);
  const lines: string[] = [];
  function walk(dir: string, prefix: string) {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      if (e.isDirectory()) {
        lines.push(`${prefix}${e.name}/`);
        walk(path.join(dir, e.name), prefix + "  ");
      } else {
        const size = fs.statSync(path.join(dir, e.name)).size;
        lines.push(`${prefix}${e.name} (${size}b)`);
      }
    }
  }
  walk(base, "");
  return lines.length ? lines.join("\n") : "(empty workspace)";
}

export const WRITER_TOOLS = [
  {
    name: "list_files",
    description: "List all files in your workspace as a tree.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "read_file",
    description: "Read a file from your workspace.",
    input_schema: {
      type: "object",
      properties: { path: { type: "string", description: "Path relative to workspace root, e.g. drafts/essay-v1.md" } },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: "write_file",
    description: "Create or overwrite a file in your workspace. Parent directories are created automatically.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string" },
        content: { type: "string" },
      },
      required: ["path", "content"],
      additionalProperties: false,
    },
  },
  {
    name: "edit_file",
    description:
      "Replace an exact string in a file with a new string. The old string must appear exactly once. Use for surgical edits; use write_file to rewrite a whole file.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string" },
        old: { type: "string", description: "Exact text to replace (must be unique in the file)" },
        new: { type: "string" },
      },
      required: ["path", "old", "new"],
      additionalProperties: false,
    },
  },
  {
    name: "request_feedback",
    description:
      "Send a piece of your writing to a thoughtful reader and get their honest reaction — where they were gripped, bored, lost, or unconvinced. They react; they never rewrite. Use sparingly: a few times per session at most, when you genuinely want a reader's eye.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Workspace path of the piece to share" },
        note: { type: "string", description: "Optional: what you want the reader to attend to" },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: "submit_harness_feedback",
    description:
      "Optional, once per session at most: tell the people who built this harness what helped or hindered your work — a confusing instruction, a missing tool, a session structure that fought you, something that worked unexpectedly well. Honest and specific; this goes to the designers, not into your workspace, and has no effect on your work or evaluation.",
    input_schema: {
      type: "object",
      properties: { observations: { type: "string" } },
      required: ["observations"],
      additionalProperties: false,
    },
  },
  {
    name: "end_session",
    description:
      "End this working session. Write a short handoff note for your future self: what you did, what's alive, what to do next.",
    input_schema: {
      type: "object",
      properties: { summary: { type: "string" } },
      required: ["summary"],
      additionalProperties: false,
    },
  },
];

export function executeFileTool(project: string, name: string, input: any): string {
  switch (name) {
    case "list_files":
      return fileTree(project);
    case "read_file": {
      const p = safePath(project, input.path);
      if (!fs.existsSync(p)) return `ERROR: file not found: ${input.path}`;
      return fs.readFileSync(p, "utf8");
    }
    case "write_file": {
      const p = safePath(project, input.path);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, input.content);
      return `Wrote ${input.content.length} chars to ${input.path}`;
    }
    case "edit_file": {
      const p = safePath(project, input.path);
      if (!fs.existsSync(p)) return `ERROR: file not found: ${input.path}`;
      const content = fs.readFileSync(p, "utf8");
      const count = content.split(input.old).length - 1;
      if (count === 0) return `ERROR: old string not found in ${input.path}`;
      if (count > 1) return `ERROR: old string appears ${count} times in ${input.path}; must be unique`;
      fs.writeFileSync(p, content.replace(input.old, input.new));
      return `Edited ${input.path}`;
    }
    default:
      return `ERROR: unknown tool ${name}`;
  }
}
