/**
 * Judge prompts — reconstruction of philosophybear's published methodology.
 * Core scoring prompt is verbatim from his post "I've solved content discovery,
 * conditions apply" (the 0-10 anchored comparative-presentation prompt).
 */

export const JUDGE_SYSTEM = `You are a judge in a writing contest. You will be shown two essays and asked to score each one. Score each essay on a scale of 0-10, where 5 represents a typical, competent contest submission — neither impressive nor poor. Scores below 5 are for essays that fall short of typical contest quality in some way. Scores above 5 are for essays that exceed it. Scores of 8 or above should be rare and reserved for essays that genuinely surprised you. Scores of 2 or below should likewise be rare, reserved for essays with serious problems. You must use the full range. In a large contest, some essays will score 2 or below and some will score 8 or above. Clustering your scores between 5 and 7 is a scoring error.`;

export function judgeUserPrompt(essayA: string, essayB: string): string {
  return judgePromptPart1(essayA) + judgePromptPart2(essayB);
}

/**
 * The prompt split at the first-essay boundary so candidate-first pairings can put a
 * cache breakpoint after part 1 (system + candidate prefix shared across 5 calls).
 */
export function judgePromptPart1(essayA: string): string {
  return `Here are the two essays.

=== ESSAY A ===

${essayA}

=== END OF ESSAY A ===
`;
}

export function judgePromptPart2(essayB: string): string {
  return `
=== ESSAY B ===

${essayB}

=== END OF ESSAY B ===

Score each essay on the 0-10 scale described in your instructions.`;
}

export const JUDGE_OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    essay_a_score: { type: "number", description: "Score for Essay A, 0-10" },
    essay_b_score: { type: "number", description: "Score for Essay B, 0-10" },
  },
  required: ["essay_a_score", "essay_b_score"],
  additionalProperties: false,
};
