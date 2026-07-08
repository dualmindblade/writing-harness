import fs from "node:fs";
import path from "node:path";
import { RUNS_DIR } from "../config.js";
import { loadPool, scoreEssay, sanitizeForJudge, JUDGE_PROFILES } from "../judge/judge.js";
import { projectDir } from "../writer/tools.js";
import { totalSpend } from "../ledger.js";

/**
 * v2 validation pass: score the expA baseline and (post-refinement) harness essays
 * under the v2 profile (known mechanism 70% + Sonnet/GPT/Gemini 30%).
 * Reports the cheap→v2 transfer and whether the harness edge persists.
 */

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const profile = (arg("profile") ?? "v2") as keyof typeof JUDGE_PROFILES;
const RESULTS_PATH = path.join(RUNS_DIR, `validate-${profile}.json`);

function newestDraft(project: string): string | null {
  const dir = path.join(projectDir(project), "drafts");
  if (!fs.existsSync(dir)) return null;
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => ({ f, m: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.m - a.m);
  return files.length ? path.join(dir, files[0].f) : null;
}

const targets: { id: string; file: string }[] = [];
for (let i = 0; i < 8; i++) {
  const baseline = path.join(RUNS_DIR, "baselines", `expA-t${i}.md`);
  if (fs.existsSync(baseline)) targets.push({ id: `t${i}-baseline`, file: baseline });
  const harness = newestDraft(`expA-t${i}`);
  if (harness) targets.push({ id: `t${i}-harness`, file: harness });
}

const pool = loadPool();
const results: any = fs.existsSync(RESULTS_PATH) ? JSON.parse(fs.readFileSync(RESULTS_PATH, "utf8")) : {};

for (const t of targets) {
  if (results[t.id]) continue;
  const text = sanitizeForJudge(fs.readFileSync(t.file, "utf8").replace(/<!--[\s\S]*?-->/g, ""));
  console.log(`[validate] ${t.id} (${text.split(/\s+/).length} words)…`);
  const r = await scoreEssay(text, pool, { profile, seed: 42, concurrency: 6, purpose: `validate:${profile}` });
  results[t.id] = { file: t.file, ensemble: r.ensembleMean, perModel: Object.fromEntries(Object.entries(r.perModel).map(([m, v]) => [m, v.mean])) };
  fs.writeFileSync(RESULTS_PATH, JSON.stringify(results, null, 2));
  console.log(`[validate] ${t.id}: ${r.ensembleMean.toFixed(2)} | spend $${totalSpend().toFixed(2)}`);
}

console.log(`\n=== ${profile.toUpperCase()} VALIDATION ===`);
console.log(`topic | baseline | harness | diff`);
const diffs: number[] = [];
for (let i = 0; i < 8; i++) {
  const b = results[`t${i}-baseline`];
  const h = results[`t${i}-harness`];
  if (!b || !h) continue;
  const d = h.ensemble - b.ensemble;
  diffs.push(d);
  console.log(`t${i}: ${b.ensemble.toFixed(2)} | ${h.ensemble.toFixed(2)} | ${d >= 0 ? "+" : ""}${d.toFixed(2)}`);
}
if (diffs.length) {
  const mean = diffs.reduce((a, b) => a + b, 0) / diffs.length;
  console.log(`\nMean diff under ${profile}: ${mean >= 0 ? "+" : ""}${mean.toFixed(2)} | harness wins ${diffs.filter((d) => d > 0).length}/${diffs.length}`);
}
console.log(`Total spend: $${totalSpend().toFixed(2)}`);
