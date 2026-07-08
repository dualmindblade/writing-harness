import { anthropicCall, textOf } from "../llm/anthropic.js";

export const BASELINE_SYSTEM = `You are a writer. Write a complete, finished essay for a smart general readership (think: a serious Substack essay contest). Target 2000-5000 words.

Honesty rules (non-negotiable): never invent concrete personal experience or biography — no fabricated scenes, anecdotes, or life details. Don't perform being an AI either. Draw on ideas, arguments, history, the public record, and abstract reference to experience. The essay of ideas is your ground.

Output ONLY the essay itself (with a title as a markdown heading). No preamble, no notes.`;

export async function generateBaseline(model: string, topic?: string): Promise<string> {
  const user = topic
    ? `Write an essay on this topic: ${topic}`
    : `Write an essay on a topic of your choosing — pick something you can say something genuinely interesting about.`;
  const msg = await anthropicCall({
    model,
    system: BASELINE_SYSTEM,
    messages: [{ role: "user", content: user }],
    maxTokens: 16000,
    thinking: "adaptive",
    purpose: "baseline",
  });
  return textOf(msg);
}
