import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const WORKSPACE_DIR = path.join(ROOT, "workspace");
// Override with POOL_DIR env var to judge against an alternate pool (e.g. pool-elite).
// Scores are pool-relative: never compare numbers across pool versions.
export const POOL_DIR = process.env.POOL_DIR
  ? path.resolve(ROOT, process.env.POOL_DIR)
  : path.join(ROOT, "pool");
export const RUNS_DIR = path.join(ROOT, "runs");

export const MODELS = {
  writer: "claude-opus-4-8",
  writerFinal: "claude-fable-5",
  critic: "claude-sonnet-4-6",
  judgeCheap: "claude-haiku-4-5",
  judgeStrong: "claude-opus-4-8",
  judgeSonnet: "claude-sonnet-4-6",
  judgeOpenAICheap: "gpt-5.4-mini",
  judgeOpenAIStrong: "gpt-5.4",
  judgeGptBig: "gpt-5.5",
  judgeGemini: "gemini-3.5-flash",
  diagnostic: "claude-sonnet-4-6",
  // QC kept disjoint from all judge components so the drift tripwire stays independent
  qcOpenAI: process.env.QC_OPENAI_MODEL ?? "gpt-5.2",
  qcGemini: process.env.QC_GEMINI_MODEL ?? "gemini-2.5-pro",
};

export const MODEL_ALIASES: Record<string, string> = {
  haiku: "claude-haiku-4-5",
  sonnet: "claude-sonnet-4-6",
  opus: "claude-opus-4-8",
  opus46: "claude-opus-4-6",
  opus47: "claude-opus-4-7",
  fable: "claude-fable-5",
};

// $ per million tokens. OpenAI/Gemini entries are estimates — close enough for budgeting.
export const PRICES: Record<string, { in: number; out: number }> = {
  "claude-haiku-4-5": { in: 1, out: 5 },
  "claude-sonnet-4-6": { in: 3, out: 15 },
  "claude-opus-4-8": { in: 5, out: 25 },
  "claude-opus-4-7": { in: 5, out: 25 },
  "claude-opus-4-6": { in: 5, out: 25 },
  "claude-fable-5": { in: 10, out: 50 },
  "gpt-4o-mini": { in: 0.15, out: 0.6 },
  "gpt-5.4-mini": { in: 0.25, out: 2 },
  "gpt-5.4": { in: 1.25, out: 10 },
  "gpt-5.5": { in: 1.25, out: 10 },
  "gpt-5.2": { in: 1.25, out: 10 },
  "gemini-2.5-flash": { in: 0.3, out: 2.5 },
  "gemini-2.5-pro": { in: 1.25, out: 10 },
  "gemini-3.5-flash": { in: 0.3, out: 2.5 },
};
export const CACHE_READ_MULT = 0.1;
export const CACHE_WRITE_MULT = 1.25;
export const WEB_SEARCH_COST = 0.01; // $ per search

export const BUDGET_CAP_USD = Number(process.env.BUDGET_CAP_USD ?? 450);

export function priceFor(model: string): { in: number; out: number } {
  const exact = PRICES[model];
  if (exact) return exact;
  const key = Object.keys(PRICES).find((k) => model.startsWith(k) || k.startsWith(model));
  if (key) return PRICES[key];
  return { in: 5, out: 25 }; // conservative fallback
}
