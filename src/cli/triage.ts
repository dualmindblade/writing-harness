import fs from "node:fs";
import path from "node:path";
import { RUNS_DIR } from "../config.js";
import { loadPool, scoreEssay, scoreEssayMultiSeed, sanitizeForJudge, JUDGE_PROFILES } from "../judge/judge.js";
import { assessQuality } from "../refine/qc.js";
import { totalSpend } from "../ledger.js";

/**
 * Triage: cheap-judge + QC any set of essay files. Usage:
 *   npx tsx src/cli/triage.ts [--profile cheap|v2] [--out <results.json>] <file> [file...]
 */

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const profile = (arg("profile") ?? "cheap") as keyof typeof JUDGE_PROFILES;
const nSeeds = Number(arg("seeds") ?? 1);
const OPT_FLAGS = ["--profile", "--seeds", "--out"];
const files = process.argv
  .slice(2)
  .filter((a, i, arr) => !a.startsWith("--") && !OPT_FLAGS.includes(arr[i - 1]));

if (!files.length) {
  console.log("Usage: npx tsx src/cli/triage.ts [--profile cheap|v2] <file> [file...]");
  process.exit(1);
}

const pool = loadPool();
const RESULTS_PATH = arg("out") ? path.resolve(arg("out")!) : path.join(RUNS_DIR, `triage-${profile}.json`);
const results: any = fs.existsSync(RESULTS_PATH) ? JSON.parse(fs.readFileSync(RESULTS_PATH, "utf8")) : {};

for (const file of files) {
  const key = path.basename(file).replace(/\.md$/, "");
  const raw = fs.readFileSync(file, "utf8");
  const text = sanitizeForJudge(raw.replace(/<!--[\s\S]*?-->/g, ""));
  const hash = text.length; // crude staleness check: re-eval if text changed size
  if (results[key]?.hash === hash) {
    console.log(`[triage] ${key}: cached (judge=${results[key].judge.toFixed(2)} qc=${results[key].qc?.toFixed(2)})`);
    continue;
  }
  console.log(`[triage] ${key} (${text.split(/\s+/).length} words)…`);
  const opts = { profile, seed: 42, concurrency: 6, purpose: `triage:${key}` };
  const [judge, qc] = await Promise.all([
    nSeeds > 1 ? scoreEssayMultiSeed(text, pool, opts, nSeeds) : scoreEssay(text, pool, opts),
    assessQuality(text),
  ]);
  const mean = "ensembleMean" in judge ? judge.ensembleMean : judge.mean;
  results[key] = {
    file,
    hash,
    words: text.split(/\s+/).length,
    judge: mean,
    judgeSd: "sd" in judge ? +judge.sd.toFixed(3) : undefined,
    seeds: nSeeds,
    qc: qc.mean,
    qcFlags: qc.flags,
  };
  fs.writeFileSync(RESULTS_PATH, JSON.stringify(results, null, 2));
  console.log(`[triage] ${key}: judge=${mean.toFixed(2)} qc=${qc.mean?.toFixed(2)}${qc.flags.length ? ` flags=[${qc.flags.join(", ")}]` : ""}`);
}

console.log(`\n=== TRIAGE (${profile}) ===`);
const rows = Object.entries(results)
  .filter(([k]) => files.some((f) => path.basename(f).replace(/\.md$/, "") === k))
  .sort((a: any, b: any) => b[1].judge - a[1].judge);
for (const [k, v] of rows as any) {
  console.log(`${k.padEnd(28)} judge=${v.judge.toFixed(2)} qc=${v.qc?.toFixed(2) ?? "n/a"} ${String(v.words).padStart(5)}w ${v.qcFlags?.length ? "⚑ " + v.qcFlags.join(",") : ""}`);
}
console.log(`\nTotal spend: $${totalSpend().toFixed(2)}`);
