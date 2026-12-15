import "server-only";

import { parseJson, postJson, withSchema } from "./json";
import type { LlmRequest, LlmResult, Provider, ProviderId } from "./types";

/*
 * One adapter for every OpenAI-compatible Chat Completions API:
 *   - ChatGPT (OpenAI)        OPENAI_API_KEY, OPENAI_MODEL (default gpt-4.1-mini)
 *   - Grok (xAI)              XAI_API_KEY,   GROK_MODEL   (default grok-3-mini)
 *   - OpenRouter              OPENROUTER_API_KEY, OPENROUTER_MODEL (default openrouter/free; also Llama, Qwen…)
 *   - Local runtimes          see local.ts (Ollama, llama.cpp server, GPT4All)
 * The stable cache prefix is always sent first, so OpenAI's and xAI's automatic prompt caching can
 * reuse it (`usage.prompt_tokens_details.cached_tokens`).
 */

type Options = {
  id: ProviderId;
  label: string;
  baseUrl: () => string;
  apiKey: () => string | undefined;
  model: () => string;
  /** Some runtimes accept `response_format: json_object`; others only follow the prompt. */
  jsonMode: boolean;
  extraHeaders?: Record<string, string>;
  ready?: () => boolean;
  timeoutMs?: number;
};

export function openAiCompatible(o: Options): Provider {
  return {
    id: o.id,
    label: o.label,
    ready: o.ready ?? (() => !!o.apiKey()),
    model: o.model,
    async ask({ system, cachePrefix, messages, maxTokens, schema }: LlmRequest): Promise<LlmResult> {
      const key = o.apiKey();
      const model = o.model();
      const data = await postJson(
        o.id,
        `${o.baseUrl().replace(/\/$/, "")}/chat/completions`,
        { ...(key ? { Authorization: `Bearer ${key}` } : {}), ...o.extraHeaders },
        {
          model,
          max_tokens: maxTokens,
          temperature: 0.2,
          ...(o.jsonMode ? { response_format: { type: "json_object" } } : {}),
          messages: [{ role: "system", content: withSchema(cachePrefix ? `${cachePrefix}\n\n${system}` : system, schema) }, ...messages],
        },
        o.timeoutMs,
      );
      const text: string | undefined = data?.choices?.[0]?.message?.content;
      if (!text) throw new Error(`${o.id} returned no text`);
      const u = data?.usage ?? {};
      return {
        data: parseJson(text),
        model,
        usage: { inputTokens: u.prompt_tokens ?? 0, outputTokens: u.completion_tokens ?? 0, cachedTokens: u.prompt_tokens_details?.cached_tokens ?? 0 },
      };
    },
  };
}

/** ChatGPT models through the OpenAI API. */
export const openai = openAiCompatible({
  id: "openai",
  label: "ChatGPT (OpenAI)",
  baseUrl: () => process.env.OPENAI_BASE_URL || "https://api.openai.com/v1",
  apiKey: () => process.env.OPENAI_API_KEY,
  model: () => process.env.OPENAI_MODEL || "gpt-4.1-mini",
  jsonMode: true,
});

/** Grok models through the xAI API (OpenAI-compatible). */
export const grok = openAiCompatible({
  id: "grok",
  label: "Grok (xAI)",
  baseUrl: () => "https://api.x.ai/v1",
  apiKey: () => process.env.XAI_API_KEY,
  model: () => process.env.GROK_MODEL || "grok-3-mini",
  jsonMode: true,
});

/** OpenRouter: free models plus hosted Llama / Qwen / DeepSeek when OPENROUTER_MODEL names one. */
export const openRouter = openAiCompatible({
  id: "openrouter",
  label: "OpenRouter",
  baseUrl: () => "https://openrouter.ai/api/v1",
  apiKey: () => process.env.OPENROUTER_API_KEY,
  model: () => process.env.OPENROUTER_MODEL || "openrouter/free",
  jsonMode: false,
  extraHeaders: { "X-Title": "FoodBridge" },
});
