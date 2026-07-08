import fs from "node:fs";
import path from "node:path";
import { POOL_DIR, RUNS_DIR, MODELS } from "../config.js";
import { anthropicCall } from "../llm/anthropic.js";
import { openaiJson, geminiJson } from "../llm/qc-clients.js";
import { JUDGE_SYSTEM, judgeUserPrompt, judgePromptPart1, judgePromptPart2, JUDGE_OUTPUT_SCHEMA } from "./prompts.js";

export interface JudgeComponent {
  provider: "anthropic" | "openai" | "gemini";
  model: string;
  weight: number;
}

/**
 * Judge profiles.
 * - "known": pb's published mechanism exactly (Haiku + Opus, equal weight).
 * - "v2": known mechanism at 70% + three other families at 30%, hedging against
 *   undisclosed wrinkles ("perhaps adding Sonnet or even ChatGPT or Gemini" — his words).
 * - "cheap": refinement-loop signal — three families, no Opus, ~15x cheaper than v2.
 */
export const JUDGE_PROFILES: Record<string, JudgeComponent[]> = {
  known: [
    { provider: "anthropic", model: MODELS.judgeCheap, weight: 0.5 },
    { provider: "anthropic", model: MODELS.judgeStrong, weight: 0.5 },
  ],
  v2: [
    { provider: "anthropic", model: MODELS.judgeCheap, weight: 0.35 },
    { provider: "anthropic", model: MODELS.judgeStrong, weight: 0.35 },
    { provider: "anthropic", model: MODELS.judgeSonnet, weight: 0.1 },
    { provider: "openai", model: MODELS.judgeOpenAIStrong, weight: 0.1 },
    { provider: "gemini", model: MODELS.judgeGemini, weight: 0.1 },
  ],
  cheap: [
    { provider: "anthropic", model: MODELS.judgeCheap, weight: 0.7 },
    { provider: "openai", model: MODELS.judgeOpenAICheap, weight: 0.15 },
    { provider: "gemini", model: MODELS.judgeGemini, weight: 0.15 },
  ],
  // Single non-Claude judges, for the judge-size / family-bias diagnostic.
  gpt55: [{ provider: "openai", model: MODELS.judgeGptBig, weight: 1 }],
  gpt54: [{ provider: "openai", model: MODELS.judgeOpenAIStrong, weight: 1 }],
  gemini35: [{ provider: "gemini", model: MODELS.judgeGemini, weight: 1 }],
};

export interface PoolEssay {
  id: string;
  title: string;
  text: string;
  words: number;
}

export interface PairingResult {
  rivalId: string;
  candidateFirst: boolean;
  model: string;
  candidateScore: number;
  rivalScore: number;
}

export interface JudgeResult {
  perModel: Record<string, { mean: number; scores: number[]; weight: number }>;
  ensembleMean: number; // weighted by component weights
  pairings: PairingResult[];
  k: number;
  poolIds: string[];
}

export interface MultiSeedResult {
  runs: JudgeResult[];
  mean: number;
  sd: number;
  seeds: number[];
}

/**
 * Strip source-identifying material so the judge sees only the essay body:
 * the title heading, editorial preambles like "[This is one of the finalists...]",
 * and subscription boilerplate.
 */
export function sanitizeForJudge(raw: string): string {
  let text = raw.trim();
  // Drop a leading markdown title line
  text = text.replace(/^#[^\n]*\n+/, "");
  // Drop leading bracketed editorial notes (possibly multiple)
  while (/^\[[^\]]{20,}\]\s*\n/.test(text)) {
    text = text.replace(/^\[[^\]]{20,}\]\s*\n+/, "");
  }
  // Drop common Substack boilerplate lines anywhere
  text = text
    .split("\n")
    .filter((line) => !/^(Subscribe now|Share|Leave a comment|Thanks for reading[^\n]*subscrib[^\n]*|Get \d+% off[^\n]*)\s*$/i.test(line.trim()))
    .join("\n");
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

export function loadPool(): PoolEssay[] {
  if (!fs.existsSync(POOL_DIR)) return [];
  const essays: PoolEssay[] = [];
  for (const f of fs.readdirSync(POOL_DIR).filter((f) => f.endsWith(".md") || f.endsWith(".txt"))) {
    const raw = fs.readFileSync(path.join(POOL_DIR, f), "utf8").trim();
    const firstLine = raw.split("\n")[0];
    const title = firstLine.replace(/^#\s*/, "").trim();
    const text = sanitizeForJudge(raw);
    essays.push({
      id: path.basename(f).replace(/\.(md|txt)$/, ""),
      title,
      text,
      words: text.split(/\s+/).length,
    });
  }
  return essays;
}

// Deterministic RNG so pairings are reproducible for a given seed.
function mulberry32(seed: number) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededShuffle<T>(arr: T[], seed: number): T[] {
  const rng = mulberry32(seed);
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function clampScore(n: unknown): number {
  const x = typeof n === "number" ? n : Number(n);
  if (Number.isNaN(x)) throw new Error(`Judge returned non-numeric score: ${n}`);
  return Math.max(0, Math.min(10, x));
}

async function judgeOnePair(
  component: JudgeComponent,
  first: string,
  second: string,
  purpose: string,
  cachePrefix = false // candidate-first calls share system+first-essay → cacheable
): Promise<{ firstScore: number; secondScore: number } | null> {
  const user = judgeUserPrompt(first, second);
  let parsed: any = null;
  if (component.provider === "anthropic") {
    const content: any[] = cachePrefix
      ? [
          { type: "text", text: judgePromptPart1(first), cache_control: { type: "ephemeral" } },
          { type: "text", text: judgePromptPart2(second) },
        ]
      : [{ type: "text", text: user }];
    const msg = await anthropicCall({
      model: component.model,
      system: JUDGE_SYSTEM,
      messages: [{ role: "user", content }],
      maxTokens: 4096, // headroom for reasoning-style outputs
      purpose,
      outputSchema: JUDGE_OUTPUT_SCHEMA,
    });
    const textBlock = msg.content.find((b: any) => b.type === "text") as any;
    parsed = JSON.parse(textBlock.text);
  } else if (component.provider === "openai") {
    parsed = await openaiJson(JUDGE_SYSTEM, user, JUDGE_OUTPUT_SCHEMA, purpose, component.model);
  } else {
    parsed = await geminiJson(JUDGE_SYSTEM, user, JUDGE_OUTPUT_SCHEMA, purpose, component.model);
  }
  if (!parsed) return null; // provider failure already logged; pairing dropped
  return { firstScore: clampScore(parsed.essay_a_score), secondScore: clampScore(parsed.essay_b_score) };
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export interface JudgeOpts {
  profile?: keyof typeof JUDGE_PROFILES; // default "cheap"
  components?: JudgeComponent[]; // overrides profile
  k?: number; // pairings per essay, default 10
  seed?: number;
  concurrency?: number;
  purpose?: string;
}

/**
 * Score one candidate essay against the pool, philosophybear-style:
 * k pairings against distinct pool essays, half candidate-first / half candidate-second,
 * absolute 0-10 anchored scores, per-component mean, ensemble = weight-weighted mean.
 */
export async function scoreEssay(candidateText: string, pool: PoolEssay[], opts: JudgeOpts = {}): Promise<JudgeResult> {
  const components = opts.components ?? JUDGE_PROFILES[opts.profile ?? "cheap"];
  // A candidate that is itself a pool member must never face its own text.
  const eligible = pool.filter((p) => p.text !== candidateText);
  const k = Math.min(opts.k ?? 10, eligible.length);
  if (k === 0) throw new Error("Reference pool is empty — add essays to pool/ first.");
  const seed = opts.seed ?? 42;
  const purpose = opts.purpose ?? "judge";

  const rivals = seededShuffle(eligible, seed).slice(0, k);
  // Alternate positions: even index → candidate first (so ~half/half, exactly 5/5 at k=10)
  type Job = { rival: PoolEssay; candidateFirst: boolean; component: JudgeComponent };
  const jobs: Job[] = [];
  for (const component of components) {
    rivals.forEach((rival, i) => {
      jobs.push({ rival, candidateFirst: i % 2 === 0, component });
    });
  }

  const runJob = async (job: Job): Promise<PairingResult | null> => {
    const first = job.candidateFirst ? candidateText : job.rival.text;
    const second = job.candidateFirst ? job.rival.text : candidateText;
    // Candidate-first Anthropic calls share a system+candidate prefix — cache it.
    const cachePrefix = job.candidateFirst && job.component.provider === "anthropic";
    const scores = await judgeOnePair(job.component, first, second, purpose, cachePrefix);
    if (!scores) return null;
    return {
      rivalId: job.rival.id,
      candidateFirst: job.candidateFirst,
      model: job.component.model,
      candidateScore: job.candidateFirst ? scores.firstScore : scores.secondScore,
      rivalScore: job.candidateFirst ? scores.secondScore : scores.firstScore,
    };
  };

  // Warm-up: complete ONE candidate-first call per Anthropic component before fanning
  // out, so its cache write lands and the remaining 4 candidate-first calls hit it.
  const warmups: Job[] = [];
  const rest: Job[] = [];
  const warmed = new Set<string>();
  for (const job of jobs) {
    if (job.candidateFirst && job.component.provider === "anthropic" && !warmed.has(job.component.model)) {
      warmed.add(job.component.model);
      warmups.push(job);
    } else {
      rest.push(job);
    }
  }
  const warmupResults = await Promise.all(warmups.map(runJob));
  const restResults = await mapLimit(rest, opts.concurrency ?? 4, runJob);
  const pairings = [...warmupResults, ...restResults].filter((p): p is PairingResult => p !== null);

  const perModel: JudgeResult["perModel"] = {};
  let weightedSum = 0;
  let weightTotal = 0;
  for (const component of components) {
    const scores = pairings.filter((p) => p.model === component.model).map((p) => p.candidateScore);
    if (!scores.length) {
      console.error(`[judge] component ${component.model} returned no scores — excluded from ensemble`);
      continue;
    }
    const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
    perModel[component.model] = { mean, scores, weight: component.weight };
    weightedSum += mean * component.weight;
    weightTotal += component.weight;
  }
  if (weightTotal === 0) throw new Error("All judge components failed");
  const ensembleMean = weightedSum / weightTotal;

  const result: JudgeResult = { perModel, ensembleMean, pairings, k, poolIds: rivals.map((r) => r.id) };
  logJudgeRun(result, opts, eligible.length);
  return result;
}

/**
 * Persist every judge run at pairing granularity (runs/judge-log.jsonl).
 * Rationale: triage/validate/expA historically kept only per-model means, so most
 * pairing-level data (BT/IRT food) was lost. Appending here catches every caller.
 */
function logJudgeRun(result: JudgeResult, opts: JudgeOpts, poolSize: number): void {
  try {
    fs.mkdirSync(RUNS_DIR, { recursive: true });
    const entry = {
      ts: new Date().toISOString(),
      purpose: opts.purpose ?? "judge",
      profile: opts.components ? "custom" : (opts.profile ?? "cheap"),
      seed: opts.seed ?? 42,
      k: result.k,
      poolSize,
      poolIds: result.poolIds,
      ensembleMean: result.ensembleMean,
      perModel: Object.fromEntries(Object.entries(result.perModel).map(([m, v]) => [m, v.mean])),
      pairings: result.pairings,
    };
    fs.appendFileSync(path.join(RUNS_DIR, "judge-log.jsonl"), JSON.stringify(entry) + "\n");
  } catch (err: any) {
    console.error(`[judge] failed to write judge-log.jsonl: ${err.message}`); // never block scoring on logging
  }
}

/** Judge across several seeds (different rival subsets/positions) for a noise-reduced score. */
export async function scoreEssayMultiSeed(
  candidateText: string,
  pool: PoolEssay[],
  opts: JudgeOpts,
  nSeeds: number
): Promise<MultiSeedResult> {
  const base = opts.seed ?? 42;
  const seeds = Array.from({ length: nSeeds }, (_, i) => base + i * 1000);
  const runs: JudgeResult[] = [];
  for (const seed of seeds) {
    runs.push(await scoreEssay(candidateText, pool, { ...opts, seed }));
  }
  const means = runs.map((r) => r.ensembleMean);
  const mean = means.reduce((a, b) => a + b, 0) / means.length;
  const sd = Math.sqrt(means.reduce((s, m) => s + (m - mean) ** 2, 0) / Math.max(1, means.length - 1));
  return { runs, mean, sd, seeds };
}
