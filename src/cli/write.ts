import { runSession } from "../writer/harness.js";
import { SessionType } from "../writer/sessions.js";
import { MODEL_ALIASES } from "../config.js";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const [project, sessionType] = process.argv.slice(2).filter((a) => !a.startsWith("--") && a !== arg("model") && a !== arg("turns") && a !== arg("goal"));

if (!project || !sessionType) {
  console.log(`Usage: npm run write -- <project> <voice|ideate|research|draft|revise|polish|free> [--model haiku|sonnet|opus|fable] [--turns N] [--goal "..."] [--no-web]`);
  process.exit(1);
}

const modelAlias = arg("model");
await runSession({
  project,
  sessionType: sessionType as SessionType,
  goal: arg("goal"),
  model: modelAlias ? MODEL_ALIASES[modelAlias] ?? modelAlias : undefined,
  maxTurns: arg("turns") ? Number(arg("turns")) : undefined,
  webSearch: !process.argv.includes("--no-web"),
});
