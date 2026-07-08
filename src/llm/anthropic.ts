import Anthropic from "@anthropic-ai/sdk";
import { assertBudget, record } from "../ledger.js";

export const anthropic = new Anthropic({ maxRetries: 4 });

export interface AnthropicCallOpts {
  model: string;
  system?: string | Anthropic.TextBlockParam[];
  messages: Anthropic.MessageParam[];
  tools?: any[];
  maxTokens?: number;
  purpose: string;
  thinking?: "adaptive" | "off";
  outputSchema?: Record<string, unknown>; // JSON schema for structured output
  cacheLast?: boolean; // top-level auto cache_control
  container?: string; // continue a server-tool (code-execution-backed) container
}

function logUsage(model: string, purpose: string, usage: any) {
  const webSearches = usage?.server_tool_use?.web_search_requests ?? 0;
  record({
    provider: "anthropic",
    model,
    purpose,
    inputTokens: usage?.input_tokens ?? 0,
    outputTokens: usage?.output_tokens ?? 0,
    cacheReadTokens: usage?.cache_read_input_tokens ?? 0,
    cacheWriteTokens: usage?.cache_creation_input_tokens ?? 0,
    webSearches,
  });
}

export async function anthropicCall(opts: AnthropicCallOpts): Promise<Anthropic.Message> {
  assertBudget();
  const isFable = opts.model.startsWith("claude-fable") || opts.model.startsWith("claude-mythos");
  const params: any = {
    model: opts.model,
    max_tokens: opts.maxTokens ?? 16000,
    messages: opts.messages,
  };
  if (opts.system) params.system = opts.system;
  if (opts.tools?.length) params.tools = opts.tools;
  // Fable: thinking always on, omit the param entirely. Haiku: adaptive unsupported.
  const supportsAdaptive = /claude-(opus-4-[678]|sonnet-4-6)/.test(opts.model);
  if (!isFable && supportsAdaptive && opts.thinking === "adaptive") params.thinking = { type: "adaptive" };
  if (opts.outputSchema) {
    params.output_config = { format: { type: "json_schema", schema: opts.outputSchema } };
  }
  if (opts.cacheLast) params.cache_control = { type: "ephemeral" };
  if (opts.container) params.container = opts.container;

  // Stream for anything that could be long; finalMessage() gives the complete message.
  const stream = anthropic.messages.stream(params);
  const message = await stream.finalMessage();
  logUsage(opts.model, opts.purpose, message.usage);
  return message;
}

export function textOf(message: Anthropic.Message): string {
  return message.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n");
}
