import fs from "node:fs";
import path from "node:path";
import { RUNS_DIR, WORKSPACE_DIR, MODEL_ALIASES } from "../config.js";
import { geminiJson } from "../llm/qc-clients.js";
import { generateBaseline } from "../writer/baseline.js";
import { runSession } from "../writer/harness.js";
import { SESSION_INSTRUCTIONS } from "../writer/sessions.js";
import { projectDir } from "../writer/tools.js";
import { loadPool, scoreEssayMultiSeed, sanitizeForJudge } from "../judge/judge.js";
import { assessQuality } from "../refine/qc.js";
import { totalSpend } from "../ledger.js";

/**
 * Experiment A: harness vs single-shot baseline, paired by topic.
 * Topics are generated once by a neutral model (Gemini — not the writer family) and
 * frozen in runs/expA-topics.json. Results accumulate in runs/expA-results.json so the
 * run is resumable per topic.
 */

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const modelAlias = arg("model") ?? "sonnet";
const WRITER_MODEL = MODEL_ALIASES[modelAlias] ?? modelAlias;
const N_TOPICS = Number(arg("topics") ?? 8);
const N_SEEDS = Number(arg("seeds") ?? 2);
const TOPICS_PATH = path.join(RUNS_DIR, "expA-topics.json");
const RESULTS_PATH = path.join(RUNS_DIR, "expA-results.json");

async function getTopics(): Promise<string[]> {
  if (fs.existsSync(TOPICS_PATH)) return JSON.parse(fs.readFileSync(TOPICS_PATH, "utf8"));
  console.log("[expA] generating frozen topic list via Gemini…");
  const res = await geminiJson(
    `You generate essay topics for a writing experiment. Topics must suit an "essay of ideas" — argumentative, analytic, or critical — NOT memoir (the writers may not invent personal experience). Good topics have a genuine open question, room for a contrarian or surprising angle, and concrete material available from history, science, culture, or the public record. Avoid topics that are already internet-cliché hot takes. Vary the domains widely.`,
    `Generate exactly ${N_TOPICS} essay topics, each a single sentence framing a question or tension (not a title).`,
    {
      type: "object",
      properties: { topics: { type: "array", items: { type: "string" } } },
      required: ["topics"],
      additionalProperties: false,
    },
    "expA:topics"
  );
  if (!res?.topics?.length) throw new Error("Topic generation failed");
  const topics = res.topics.slice(0, N_TOPICS);
  fs.mkdirSync(RUNS_DIR, { recursive: true });
  fs.writeFileSync(TOPICS_PATH, JSON.stringify(topics, null, 2));
  return topics;
}

function loadResults(): any {
  return fs.existsSync(RESULTS_PATH) ? JSON.parse(fs.readFileSync(RESULTS_PATH, "utf8")) : {};
}
function saveResults(r: any) {
  fs.writeFileSync(RESULTS_PATH, JSON.stringify(r, null, 2));
}

function newestDraftPath(project: string): string | null {
  const dir = path.join(projectDir(project), "drafts");
  if (!fs.existsSync(dir)) return null;
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => ({ f, m: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.m - a.m);
  return files.length ? path.join(dir, files[0].f) : null;
}

function ensureVoice(project: string) {
  const src = path.join(WORKSPACE_DIR, "expA-voice", "VOICE.md");
  const dst = path.join(projectDir(project), "VOICE.md");
  if (fs.existsSync(src) && !fs.existsSync(dst)) fs.copyFileSync(src, dst);
}

/** Retry an arm once after a pause — transient network/rate failures shouldn't kill a topic. */
async function withRetry<T>(label: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err: any) {
    console.error(`[expA] ${label} failed (${err.message}); retrying in 90s…`);
    await new Promise((r) => setTimeout(r, 90_000));
    return await fn();
  }
}

async function evaluate(text: string, label: string) {
  const pool = loadPool();
  const clean = sanitizeForJudge(text.replace(/<!--[\s\S]*?-->/g, ""));
  const [judge, qc] = await Promise.all([
    scoreEssayMultiSeed(clean, pool, { profile: "cheap", purpose: `expA:judge:${label}` }, N_SEEDS),
    assessQuality(clean),
  ]);
  return { judgeMean: judge.mean, judgeSd: judge.sd, qcMean: qc.mean, qcFlags: qc.flags, words: clean.split(/\s+/).length };
}

const topics = await getTopics();
console.log(`[expA] ${topics.length} topics, writer=${WRITER_MODEL}, seeds=${N_SEEDS}`);
topics.forEach((t, i) => console.log(`  ${i}: ${t}`));

const results = loadResults();

for (let i = 0; i < topics.length; i++) {
  const topic = topics[i];
  const key = `t${i}`;
  results[key] ??= { topic };

  try {
    // Arm 1: baseline (single-shot)
    if (!results[key].baseline) {
      console.log(`\n[expA] topic ${i}: baseline arm…`);
      const text = await withRetry(`t${i} baseline`, () => generateBaseline(WRITER_MODEL, topic));
      const file = path.join(RUNS_DIR, "baselines", `expA-t${i}.md`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
      results[key].baseline = { file, ...(await withRetry(`t${i} baseline eval`, () => evaluate(text, `t${i}-baseline`))) };
      delete results[key].error;
      saveResults(results);
      console.log(`[expA] t${i} baseline: judge=${results[key].baseline.judgeMean.toFixed(2)} qc=${results[key].baseline.qcMean?.toFixed(2)}`);
    }

    // Arm 2: harness (research + draft sessions in a per-topic project)
    if (!results[key].harness) {
      console.log(`\n[expA] topic ${i}: harness arm…`);
      const project = `expA-t${i}`;
      ensureVoice(project);
      if (!newestDraftPath(project)) {
        await withRetry(`t${i} research session`, () =>
          runSession({
            project,
            sessionType: "free",
            goal: `${SESSION_INSTRUCTIONS.research}\n\nYour assigned topic for this piece: "${topic}". Research this topic specifically; create or update a notes/ file with your developing take on it.`,
            model: WRITER_MODEL,
            maxTurns: 15,
            webSearch: true,
          })
        );
        await withRetry(`t${i} draft session`, () =>
          runSession({
            project,
            sessionType: "free",
            goal: `${SESSION_INSTRUCTIONS.draft}\n\nYour assigned topic for this piece: "${topic}". The draft must engage this topic (your angle on it is yours to choose).`,
            model: WRITER_MODEL,
            maxTurns: 20,
            webSearch: false,
          })
        );
      }
      const draftPath = newestDraftPath(project);
      if (!draftPath) throw new Error(`no draft produced for topic ${i}`);
      const text = fs.readFileSync(draftPath, "utf8");
      results[key].harness = { file: draftPath, ...(await withRetry(`t${i} harness eval`, () => evaluate(text, `t${i}-harness`))) };
      delete results[key].error;
      saveResults(results);
      console.log(`[expA] t${i} harness: judge=${results[key].harness.judgeMean.toFixed(2)} qc=${results[key].harness.qcMean?.toFixed(2)}`);
    }
  } catch (err: any) {
    console.error(`[expA] topic ${i} FAILED: ${err.message} — continuing`);
    results[key].error = err.message;
    saveResults(results);
  }
  console.log(`[expA] spend so far: $${totalSpend().toFixed(2)}`);
}

// Report
console.log(`\n=== EXPERIMENT A RESULTS (writer=${WRITER_MODEL}) ===`);
console.log(`topic | baseline judge | harness judge | diff | baseline qc | harness qc`);
const diffs: number[] = [];
for (let i = 0; i < topics.length; i++) {
  const r = results[`t${i}`];
  if (!r?.baseline || !r?.harness) {
    console.log(`t${i}: incomplete${r?.error ? ` (${r.error})` : ""}`);
    continue;
  }
  const d = r.harness.judgeMean - r.baseline.judgeMean;
  diffs.push(d);
  console.log(
    `t${i}: ${r.baseline.judgeMean.toFixed(2)} | ${r.harness.judgeMean.toFixed(2)} | ${d >= 0 ? "+" : ""}${d.toFixed(2)} | ${r.baseline.qcMean?.toFixed(2)} | ${r.harness.qcMean?.toFixed(2)}`
  );
}
if (diffs.length) {
  const mean = diffs.reduce((a, b) => a + b, 0) / diffs.length;
  const wins = diffs.filter((d) => d > 0).length;
  console.log(`\nMean diff: ${mean >= 0 ? "+" : ""}${mean.toFixed(2)} | harness wins ${wins}/${diffs.length}`);
}
console.log(`\nTotal spend: $${totalSpend().toFixed(2)}`);
