import fs from "node:fs";
import path from "node:path";
import { RUNS_DIR, MODEL_ALIASES } from "../config.js";
import { generateBaseline } from "../writer/baseline.js";

/**
 * Baseline arm for experiments: a single-shot essay from the same model the harness
 * uses, with the same honesty rules and target conditions but NO workspace, NO voice
 * charter, NO research tools, NO revision. The harness's value = harness − this.
 */

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const topic = arg("topic");
const modelAlias = arg("model") ?? "sonnet";
const model = MODEL_ALIASES[modelAlias] ?? modelAlias;
const n = Number(arg("n") ?? 1);

const outDir = path.join(RUNS_DIR, "baselines");
fs.mkdirSync(outDir, { recursive: true });

for (let i = 0; i < n; i++) {
  const text = await generateBaseline(model, topic);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const slug = topic ? topic.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30) : "freechoice";
  const file = path.join(outDir, `${modelAlias}-${slug}-${stamp}-${i}.md`);
  fs.writeFileSync(file, text);
  console.log(`Saved ${file} (${text.split(/\s+/).length} words)`);
}
