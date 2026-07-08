import OpenAI from "openai";
import { GoogleGenAI } from "@google/genai";
import { MODELS } from "../config.js";
import { assertBudget, record } from "../ledger.js";

const openai = new OpenAI();
const gemini = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

/** Ask OpenAI for a JSON response matching the given schema. Returns parsed object or null on failure. */
export async function openaiJson(
  system: string,
  user: string,
  schema: Record<string, unknown>,
  purpose: string,
  model: string = MODELS.qcOpenAI
): Promise<any | null> {
  assertBudget();
  try {
    const res = await openai.chat.completions.create({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      response_format: {
        type: "json_schema",
        json_schema: { name: "result", strict: true, schema },
      },
    });
    record({
      provider: "openai",
      model,
      purpose,
      inputTokens: res.usage?.prompt_tokens ?? 0,
      outputTokens: res.usage?.completion_tokens ?? 0,
    });
    const content = res.choices[0]?.message?.content;
    return content ? JSON.parse(content) : null;
  } catch (err: any) {
    console.error(`[qc] OpenAI call failed: ${err.message}`);
    return null;
  }
}

/** Ask Gemini for a JSON response. Returns parsed object or null on failure. */
export async function geminiJson(
  system: string,
  user: string,
  schema: Record<string, unknown>,
  purpose: string,
  model: string = MODELS.qcGemini
): Promise<any | null> {
  assertBudget();
  try {
    const res = await gemini.models.generateContent({
      model,
      contents: user,
      config: {
        systemInstruction: system,
        responseMimeType: "application/json",
        responseSchema: schema,
      },
    });
    record({
      provider: "gemini",
      model,
      purpose,
      inputTokens: res.usageMetadata?.promptTokenCount ?? 0,
      outputTokens: res.usageMetadata?.candidatesTokenCount ?? 0,
    });
    return res.text ? JSON.parse(res.text) : null;
  } catch (err: any) {
    console.error(`[qc] Gemini call failed: ${err.message}`);
    return null;
  }
}
