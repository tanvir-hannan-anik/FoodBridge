import type * as z from "zod";

/** One chat turn sent to a model. */
export type ChatTurn = { role: "user" | "assistant"; content: string };

/**
 * A structured LLM request. `cachePrefix` is the large, stable part of the prompt (the approved
 * knowledge base, tool catalogues…). Providers that support it cache that prefix:
 * Anthropic prompt caching (`cache_control`), Gemini explicit context caching (`cachedContents`),
 * and OpenAI/xAI automatic prefix caching (the prefix is always sent first).
 */
export type LlmRequest = {
  system: string;
  cachePrefix?: string;
  messages: ChatTurn[];
  maxTokens: number;
  schema: z.ZodType;
};

/** Token accounting for one call, used by the admin "AI usage" panel. */
export type LlmUsage = { inputTokens: number; outputTokens: number; cachedTokens: number };

export type LlmResult = { data: unknown; usage: LlmUsage; model: string };

export type ProviderId = "gemini" | "anthropic" | "openai" | "grok" | "openrouter" | "local";

export type Provider = {
  id: ProviderId;
  /** Human label, e.g. "Claude (Anthropic)". */
  label: string;
  ready: () => boolean;
  /** The model that will answer (for status pages). */
  model: () => string;
  ask: (req: LlmRequest) => Promise<LlmResult>;
};

export class AiUnavailableError extends Error {}

/** HTTP failure from a provider; the status decides the message the user sees. */
export class ProviderError extends Error {
  constructor(
    readonly provider: string,
    readonly status: number,
    detail: string,
  ) {
    super(`${provider} ${status}: ${detail.slice(0, 300)}`);
  }
}

export const NO_USAGE: LlmUsage = { inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
