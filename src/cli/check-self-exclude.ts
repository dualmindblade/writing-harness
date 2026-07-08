import fs from "node:fs";
import { loadPool, sanitizeForJudge } from "../judge/judge.js";

/** Verify own-* pool-elite members are text-identical to their workspace drafts,
 *  so the judge's self-pairing guard fires when the slate is re-judged. */
const pairs: [string, string][] = [
  ["own-denominators", "workspace/bear-fable/drafts/denominators-v2.md"],
  ["own-footnote", "workspace/bear-opus/drafts/footnote-v2.md"],
  ["own-hollow", "workspace/bear-opus47/drafts/hollow-on-purpose-v3.md"],
  ["own-explanation-tax", "workspace/bear-opus46/drafts/explanation-tax-v2.md"],
];

const pool = loadPool();
let ok = true;
for (const [pid, file] of pairs) {
  const cand = sanitizeForJudge(fs.readFileSync(file, "utf8").replace(/<!--[\s\S]*?-->/g, ""));
  const member = pool.find((p) => p.id === pid);
  const match = !!member && member.text === cand;
  if (!match) ok = false;
  console.log(`${pid}: ${match ? "MATCH (will self-exclude)" : "NO MATCH — GUARD WILL NOT FIRE"}`);
  if (member && !match) {
    console.log(`  pool ${member.text.length} chars vs candidate ${cand.length} chars`);
  }
}
process.exit(ok ? 0 : 1);
