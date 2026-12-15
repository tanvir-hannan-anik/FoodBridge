import "server-only";

import type * as z from "zod";
import { anthropic } from "./anthropic";
import { gemini } from "./gemini";
import { local } from "./local";
import { grok, openai, openRouter } from "./openai-compatible";
import { AiUnavailableError, ProviderError, type ChatTurn, type LlmUsage, type Provider, type ProviderId } from "./types";

/*
 * The LLM gateway: the only code that calls a language model (Segment 15, extended in Segment 24).
 * Everything else in lib/ai works with plain types, so providers and models can be swapped here.
 *
 * Providers (each enabled by its key) are tried in order; if one fails (quota, outage, bad JSON)
 * the next one answers. Default order: Gemini → OpenRouter → Claude → ChatGPT → Grok → local.
 * Override with AI_PROVIDER_ORDER=local,gemini,… (e.g. local first for privacy). AI_DISABLED=true
 * turns the AI off everywhere and the assistant runs in no-AI help mode.
 */

export const PROVIDERS: Record<ProviderId, Provider> = { gemini, openrouter: openRouter, anthropic, openai, grok, local };
const DEFAULT_ORDER: ProviderId[] = ["gemini", "openrouter", "anthropic", "openai", "grok", "local"];

function order(): Provider[] {
  const custom = (process.env.AI_PROVIDER_ORDER ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is ProviderId => s in PROVIDERS);
  const ids = custom.length ? [...custom, ...DEFAULT_ORDER.filter((id) => !custom.includes(id))] : DEFAULT_ORDER;
  return ids.map((id) => PROVIDERS[id]);
}

/* ------------------------------------------------------ usage telemetry */

type Stats = LlmUsage & { calls: number; failures: number; lastModel: string | null };
const usage = ((globalThis as unknown as { __fbLlmUsage?: Map<ProviderId, Stats> }).__fbLlmUsage ??= new Map());

function record(id: ProviderId, model: string | null, u: LlmUsage | null) {
  const s = usage.get(id) ?? { calls: 0, failures: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0, lastModel: null };
  if (u) {
    s.calls++;
    s.inputTokens += u.inputTokens;
    s.outputTokens += u.outputTokens;
    s.cachedTokens += u.cachedTokens;
    s.lastModel = model;
  } else s.failures++;
  usage.set(id, s);
}

/** Configured providers in try-order, with token usage since this process started (admin AI panel, /docs). */
export function providerStatus() {
  return order().map((p) => ({ id: p.id, label: p.label, ready: p.ready(), model: p.model(), usage: usage.get(p.id) ?? null }));
}

export function aiEnabled() {
  return process.env.AI_DISABLED !== "true" && order().some((p) => p.ready());
}

/**
 * One structured call: the reply must validate against `schema`. Tries each configured provider
 * in order and returns the first valid answer; if every one fails, throws AiUnavailableError with
 * a message that's safe to show the user. `cachePrefix` is the stable part of the prompt that
 * providers cache (Anthropic prompt caching, Gemini context caching).
 */
export async function askStructured<S extends z.ZodType>(
  schema: S,
  { system, messages, maxTokens = 4000, cachePrefix }: { system: string; messages: ChatTurn[]; maxTokens?: number; cachePrefix?: string },
): Promise<z.infer<S>> {
  const ready = order().filter((p) => p.ready());
  if (!aiEnabled() || ready.length === 0) throw new AiUnavailableError("AI is not configured");

  let last: unknown = null;
  for (const provider of ready) {
    try {
      const out = await provider.ask({ system, cachePrefix, messages, maxTokens, schema });
      const parsed = schema.safeParse(out.data);
      if (parsed.success) {
        record(provider.id, out.model, out.usage);
        return parsed.data;
      }
      last = new Error(`${provider.id}: reply didn’t match the schema`);
    } catch (error) {
      last = error;
    }
    record(provider.id, null, null);
    console.warn("assistant provider failed, trying the next one:", last instanceof Error ? last.message : last);
  }

  if (last instanceof ProviderError && last.status === 429) throw new AiUnavailableError("The assistant is busy right now. Please try again in a minute.");
  if (last instanceof ProviderError && (last.status === 401 || last.status === 403)) {
    throw new AiUnavailableError("The assistant isn’t set up correctly (API key). Please tell the FoodBridge team.");
  }
  throw new AiUnavailableError("The assistant is unavailable right now. Please try again.");
}

export { AiUnavailableError, type ChatTurn };
