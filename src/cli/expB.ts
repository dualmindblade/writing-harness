import fs from "node:fs";
import path from "node:path";
import { RUNS_DIR, MODEL_ALIASES } from "../config.js";
import { refineLoop } from "../refine/loop.js";
import { projectDir } from "../writer/tools.js";
import { totalSpend } from "../ledger.js";

/**
 * Experiment B: refinement effect, within-essay. Takes the expA harness essays and runs
 * N refinement rounds on each; the refine loop itself records (judge, qc) per round.
 * Pre/post deltas are paired within-essay, so judge noise (~0.1) is the only noise.
 */

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const ROUNDS = Number(arg("rounds") ?? 2);
const modelAlias = arg("model") ?? "sonnet";
const WRITER_MODEL = MODEL_ALIASES[modelAlias] ?? modelAlias;
const RESULTS_PATH = path.join(RUNS_DIR, "expB-results.json");

function newestDraft(project: string): string | null {
  const dir = path.join(projectDir(project), "drafts");
  if (!fs.existsSync(dir)) return null;
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => ({ f, m: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.m - a.m);
  return files.length ? `drafts/${files[0].f}` : null;
}

const results: any = fs.existsSync(RESULTS_PATH) ? JSON.parse(fs.readFileSync(RESULTS_PATH, "utf8")) : {};

for (let i = 0; i < 8; i++) {
  const project = `expA-t${i}`;
  if (results[project]?.history?.length) continue; // already done
  const draft = newestDraft(project);
  if (!draft) {
    console.log(`[expB] ${project}: no draft, skipping`);
    continue;
  }
  console.log(`\n[expB] ${project}: refining ${draft} for ${ROUNDS} rounds…`);
  try {
    const history = await refineLoop({
      project,
      draft,
      rounds: ROUNDS,
      writerModel: WRITER_MODEL,
      judgeProfile: "cheap",
    });
    results[project] = {
      history: history.map((h) => ({
        round: h.round,
        draft: h.draftPath,
        judge: h.judge.ensembleMean,
        qc: h.qc.mean,
        flags: h.qc.flags,
        drift: h.driftWarning,
      })),
    };
  } catch (err: any) {
    console.error(`[expB] ${project} FAILED: ${err.message}`);
    results[project] = { error: err.message };
  }
  fs.writeFileSync(RESULTS_PATH, JSON.stringify(results, null, 2));
  console.log(`[expB] spend so far: $${totalSpend().toFixed(2)}`);
}

console.log(`\n=== EXPERIMENT B RESULTS (writer=${WRITER_MODEL}, ${ROUNDS} rounds) ===`);
console.log(`essay | judge pre→post (Δ) | qc pre→post (Δ) | drift warnings`);
const jDeltas: number[] = [];
const qDeltas: number[] = [];
for (let i = 0; i < 8; i++) {
  const r = results[`expA-t${i}`];
  if (!r?.history?.length) {
    console.log(`t${i}: ${r?.error ? `failed (${r.error})` : "skipped"}`);
    continue;
  }
  const pre = r.history[0];
  const post = r.history[r.history.length - 1];
  const jd = post.judge - pre.judge;
  const qd = post.qc != null && pre.qc != null ? post.qc - pre.qc : null;
  jDeltas.push(jd);
  if (qd !== null) qDeltas.push(qd);
  const driftCount = r.history.filter((h: any) => h.drift).length;
  console.log(
    `t${i}: ${pre.judge.toFixed(2)}→${post.judge.toFixed(2)} (${jd >= 0 ? "+" : ""}${jd.toFixed(2)}) | ${pre.qc?.toFixed(2)}→${post.qc?.toFixed(2)} (${qd !== null ? (qd >= 0 ? "+" : "") + qd.toFixed(2) : "n/a"}) | ${driftCount || "-"}`
  );
}
if (jDeltas.length) {
  const jm = jDeltas.reduce((a, b) => a + b, 0) / jDeltas.length;
  const qm = qDeltas.length ? qDeltas.reduce((a, b) => a + b, 0) / qDeltas.length : null;
  console.log(`\nMean judge Δ: ${jm >= 0 ? "+" : ""}${jm.toFixed(2)} | mean QC Δ: ${qm !== null ? (qm >= 0 ? "+" : "") + qm.toFixed(2) : "n/a"} | improved ${jDeltas.filter((d) => d > 0.1).length}/${jDeltas.length}`);
}
console.log(`Total spend: $${totalSpend().toFixed(2)}`);
