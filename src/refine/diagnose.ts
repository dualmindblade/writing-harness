import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MODELS } from "../config.js";
import { anthropicCall, textOf } from "../llm/anthropic.js";
import { JudgeResult } from "../judge/judge.js";

const BIASES = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "judge", "biases.md"),
  "utf8"
);

const DIAGNOSE_SYSTEM = `You translate automated-judge results into useful feedback for a writer entering a contest judged by an AI ensemble (with the organizer's blessing — entries are disclosed as AI-written). You have the judge's published bias map. Your job has two clearly separated parts:

PART 1 — READER-LEVEL FEEDBACK (most of your output). Read the essay as the strongest version of the judging readership: what works, what doesn't, where quality genuinely falls short. This must be feedback that would improve the essay for ANY good reader, not just this judge. Be concrete; quote the essay.

PART 2 — JUDGE-SPECIFIC NOTES (short, clearly labeled). Tactical observations about how THIS ensemble likely received the piece given its known biases — e.g. heavy explicit causal connectives, moralizing register, whether the conceit is unusual enough for Opus to reward. Frame as observations, not instructions. NEVER suggest anything that would make the essay worse for human readers to score better — if there's tension, say so explicitly.

The writer decides everything. Do not propose replacement sentences.`;

export async function diagnose(essay: string, judge: JudgeResult): Promise<string> {
  const scoreSummary = Object.entries(judge.perModel)
    .map(([m, v]) => `${m}: mean ${v.mean.toFixed(2)} over ${v.scores.length} pairings (scores: ${v.scores.join(", ")})`)
    .join("\n");

  const user = `JUDGE BIAS MAP:\n${BIASES}\n\nJUDGE RESULTS for this essay:\n${scoreSummary}\nEnsemble mean: ${judge.ensembleMean.toFixed(2)} (anchor: 5 = typical competent submission)\n\nTHE ESSAY:\n\n${essay}`;

  const msg = await anthropicCall({
    model: MODELS.diagnostic,
    system: DIAGNOSE_SYSTEM,
    messages: [{ role: "user", content: user }],
    maxTokens: 2500,
    purpose: "diagnose",
  });
  return textOf(msg);
}
