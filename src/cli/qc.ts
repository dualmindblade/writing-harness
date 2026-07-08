import fs from "node:fs";
import { assessQuality } from "../refine/qc.js";

const file = process.argv[2];
if (!file) {
  console.log("Usage: npx tsx src/cli/qc.ts <essay-file>");
  process.exit(1);
}

const result = await assessQuality(fs.readFileSync(file, "utf8"));
for (const [name, r] of [["openai", result.openai], ["gemini", result.gemini]] as const) {
  if (!r) {
    console.log(`${name}: FAILED`);
    continue;
  }
  console.log(
    `${name}: overall=${r.overall} thesis=${r.thesis} orig=${r.originality} arg=${r.argument} prose=${r.prose} struct=${r.structure}`
  );
  console.log(`  flags: ${r.flags.length ? r.flags.join(", ") : "(none)"}`);
  console.log(`  ${r.comment}\n`);
}
console.log(`QC mean: ${result.mean?.toFixed(2) ?? "n/a"}`);
