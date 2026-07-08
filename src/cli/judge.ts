import fs from "node:fs";
import { loadPool, scoreEssay, scoreEssayMultiSeed, sanitizeForJudge, JUDGE_PROFILES } from "../judge/judge.js";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const file = process.argv[2];
if (!file || file.startsWith("--")) {
  console.log("Usage: npm run judge -- <essay-file> [--profile cheap|v2|known] [--k N] [--seed N] [--seeds N]");
  process.exit(1);
}

const text = sanitizeForJudge(fs.readFileSync(file, "utf8").replace(/<!--[\s\S]*?-->/g, ""));
const pool = loadPool();
const profile = (arg("profile") ?? "cheap") as keyof typeof JUDGE_PROFILES;
console.log(`Pool: ${pool.length} essays. Candidate: ${text.split(/\s+/).length} words. Profile: ${profile}`);

const common = {
  profile,
  k: arg("k") ? Number(arg("k")) : undefined,
  seed: arg("seed") ? Number(arg("seed")) : undefined,
  purpose: "judge:cli",
};

const nSeeds = arg("seeds") ? Number(arg("seeds")) : 1;
if (nSeeds > 1) {
  const multi = await scoreEssayMultiSeed(text, pool, common, nSeeds);
  console.log(`\nAcross ${nSeeds} seeds: mean=${multi.mean.toFixed(2)} sd=${multi.sd.toFixed(2)}`);
  for (let i = 0; i < multi.runs.length; i++) {
    console.log(`  seed ${multi.seeds[i]}: ${multi.runs[i].ensembleMean.toFixed(2)}`);
  }
} else {
  const result = await scoreEssay(text, pool, common);
  console.log(`\nEnsemble mean: ${result.ensembleMean.toFixed(2)}  (anchor: 5 = typical competent submission)`);
  for (const [model, v] of Object.entries(result.perModel)) {
    console.log(`  ${model} (w=${v.weight}): ${v.mean.toFixed(2)}  [${v.scores.map((s) => s.toFixed(1)).join(", ")}]`);
  }
  console.log(`\nPer-pairing detail:`);
  for (const p of result.pairings) {
    console.log(
      `  vs ${p.rivalId.padEnd(30)} ${p.candidateFirst ? "(1st)" : "(2nd)"} ${p.model}: candidate=${p.candidateScore} rival=${p.rivalScore}`
    );
  }
}
