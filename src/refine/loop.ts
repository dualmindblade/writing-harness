import fs from "node:fs";
import path from "node:path";
import { RUNS_DIR } from "../config.js";
import { loadPool, scoreEssay, sanitizeForJudge, JudgeResult } from "../judge/judge.js";
import { assessQuality, QCResult } from "./qc.js";
import { diagnose } from "./diagnose.js";
import { runSession } from "../writer/harness.js";
import { projectDir, safePath } from "../writer/tools.js";
import { commitWorkspace } from "../writer/vcs.js";

export interface RefineRound {
  round: number;
  draftPath: string;
  judge: JudgeResult;
  qc: QCResult;
  driftWarning: boolean;
}

export interface RefineOpts {
  project: string;
  draft: string; // workspace-relative path of the starting draft
  rounds?: number;
  writerModel?: string;
  judgeProfile?: "cheap" | "v2" | "known";
  k?: number;
}

function newestDraft(project: string): string {
  const dir = path.join(projectDir(project), "drafts");
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => ({ f, m: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.m - a.m);
  if (!files.length) throw new Error("No drafts found");
  return `drafts/${files[0].f}`;
}

export async function refineLoop(opts: RefineOpts): Promise<RefineRound[]> {
  const pool = loadPool();
  const rounds = opts.rounds ?? 2;
  const judgeProfile = opts.judgeProfile ?? "cheap";
  const history: RefineRound[] = [];
  let currentDraft = opts.draft;
  let driftStreak = 0;

  for (let round = 0; round <= rounds; round++) {
    // Evaluate what a reader would see: strip the writer's HTML-comment self-notes
    // and apply the same sanitization the pool essays get (titles, boilerplate).
    const text = sanitizeForJudge(
      fs.readFileSync(safePath(opts.project, currentDraft), "utf8").replace(/<!--[\s\S]*?-->/g, "")
    );
    console.log(`\n[refine] round ${round}: judging ${currentDraft} (${text.split(/\s+/).length} words)`);

    const [judge, qc] = await Promise.all([
      scoreEssay(text, pool, { profile: judgeProfile, k: opts.k, seed: 42, purpose: `judge:refine-r${round}` }),
      assessQuality(text),
    ]);

    // Drift tripwire: judge score up while independent quality flat/down
    let driftWarning = false;
    const prev = history[history.length - 1];
    if (prev && prev.qc.mean !== null && qc.mean !== null) {
      const judgeUp = judge.ensembleMean > prev.judge.ensembleMean + 0.05;
      const qcNotUp = qc.mean <= prev.qc.mean + 0.001;
      if (judgeUp && qcNotUp) {
        driftWarning = true;
        driftStreak++;
      } else {
        driftStreak = 0;
      }
    }

    history.push({ round, draftPath: currentDraft, judge, qc, driftWarning });
    console.log(
      `[refine] judge=${judge.ensembleMean.toFixed(2)} qc=${qc.mean?.toFixed(2) ?? "n/a"}${qc.flags.length ? ` flags=[${qc.flags.join(", ")}]` : ""}${driftWarning ? "  ⚠ DRIFT WARNING" : ""}`
    );

    if (driftStreak >= 2) {
      console.error("[refine] ADVERSARIAL DRIFT DETECTED (judge↑ quality↛ twice in a row). Stopping.");
      break;
    }
    if (round === rounds) break;

    // Feedback → revision
    const feedback = await diagnose(text, judge);
    const fbDir = path.join(projectDir(opts.project), "feedback");
    fs.mkdirSync(fbDir, { recursive: true });
    const fbPath = path.join(fbDir, `judge-round-${round}.md`);
    fs.writeFileSync(
      fbPath,
      `# Feedback after judging round ${round} (${currentDraft})\n\nJudge ensemble mean: ${judge.ensembleMean.toFixed(2)} (5 = typical submission)\n\n${feedback}`
    );
    commitWorkspace(`${opts.project}/refine round ${round}: judge=${judge.ensembleMean.toFixed(2)} qc=${qc.mean?.toFixed(2) ?? "n/a"} feedback saved`);

    await runSession({
      project: opts.project,
      sessionType: "revise",
      goal: `This session is for revision of ${currentDraft}. Fresh feedback is in feedback/judge-round-${round}.md — read it first, then the draft. The feedback has two parts: reader-level (treat as a serious reader's reaction) and judge-specific notes (context about the contest's automated judge; observations, not orders — never trade real quality for judge appeal). Diagnose before operating; revise at the highest level that needs it; save as a new version (bump -vN). You decide everything.`,
      model: opts.writerModel,
      maxTurns: 25,
      webSearch: false,
    });
    currentDraft = newestDraft(opts.project);
  }

  fs.mkdirSync(RUNS_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const reportPath = path.join(RUNS_DIR, `refine-${stamp}-${opts.project}.json`);
  fs.writeFileSync(reportPath, JSON.stringify({ opts, history }, null, 2));

  console.log(`\n[refine] complete. Trajectory:`);
  for (const h of history) {
    console.log(
      `  round ${h.round}: judge=${h.judge.ensembleMean.toFixed(2)} qc=${h.qc.mean?.toFixed(2) ?? "n/a"} ${h.draftPath}${h.driftWarning ? " ⚠" : ""}`
    );
  }
  console.log(`Report: ${reportPath}`);
  return history;
}
