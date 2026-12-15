import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { ProviderError, type Provider } from "./types";

/*
 * Claude (Anthropic).
 *   ANTHROPIC_API_KEY, AI_MODEL (default claude-opus-5), AI_EFFORT (default low)
 *
 * Anthropic Prompt Caching: the stable `cachePrefix` (approved knowledge base) is sent as the first
 * system block with `cache_control: { type: "ephemeral" }`, so repeated assistant turns read it
 * from the cache (`usage.cache_read_input_tokens`) instead of paying for it again.
 */

let client: Anthropic | null = null;

export const anthropic: Provider = {
  id: "anthropic",
  label: "Claude (Anthropic)",
  ready: () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN),
  model: () => process.env.AI_MODEL || "claude-opus-5",
  async ask({ system, cachePrefix, messages, maxTokens, schema }) {
    client ??= new Anthropic({ timeout: 60_000, maxRetries: 1 });
    const effort = (["low", "medium", "high", "xhigh", "max"] as const).find((e) => e === process.env.AI_EFFORT) ?? "low";
    const model = anthropic.model();
    const systemBlocks = [
      ...(cachePrefix ? [{ type: "text" as const, text: cachePrefix, cache_control: { type: "ephemeral" as const } }] : []),
      { type: "text" as const, text: system },
    ];
    try {
      // Server-side fallbacks: a request declined by the primary model is retried on Anthropic's fallback model.
      const response = await client.beta.messages.parse({
        model,
        max_tokens: maxTokens,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: systemBlocks,
        messages,
        output_config: { effort, format: betaZodOutputFormat(schema) },
      });
      if (response.stop_reason === "refusal") throw new Error("anthropic refused");
      if (!response.parsed_output) throw new Error(`anthropic incomplete (${response.stop_reason})`);
      const u = response.usage;
      return {
        data: response.parsed_output,
        model,
        usage: {
          inputTokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
          outputTokens: u.output_tokens ?? 0,
          cachedTokens: u.cache_read_input_tokens ?? 0,
        },
      };
    } catch (error) {
      if (error instanceof Anthropic.APIError) throw new ProviderError("anthropic", error.status ?? 500, error.message);
      throw error;
    }
  },
};
