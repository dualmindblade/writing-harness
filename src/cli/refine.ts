import { refineLoop } from "../refine/loop.js";
import { MODEL_ALIASES } from "../config.js";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const positional = process.argv.slice(2).filter((a, i, arr) => !a.startsWith("--") && (i === 0 || !arr[i - 1].startsWith("--")));
const [project, draft] = positional;

if (!project || !draft) {
  console.log(`Usage: npm run refine -- <project> <drafts/file.md> [--rounds N] [--model alias] [--judge cheap|v2|known] [--k N]`);
  process.exit(1);
}

const modelAlias = arg("model");
await refineLoop({
  project,
  draft,
  rounds: arg("rounds") ? Number(arg("rounds")) : undefined,
  writerModel: modelAlias ? MODEL_ALIASES[modelAlias] ?? modelAlias : undefined,
  judgeProfile: (arg("judge") as "cheap" | "v2" | "known") ?? undefined,
  k: arg("k") ? Number(arg("k")) : undefined,
});
