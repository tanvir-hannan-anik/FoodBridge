import "server-only";

import { kvGet, kvSet } from "@/lib/cache/kv";
import { hashKey, jsonSchema, parseJson, postJson } from "./json";
import { ProviderError, type LlmRequest, type LlmResult, type Provider } from "./types";

/*
 * Google Gemini (primary provider).
 *   GEMINI_API_KEY, GEMINI_MODEL (comma list, tried in order on 429/5xx)
 *   GEMINI_CONTEXT_CACHE=off to disable explicit context caching
 *
 * Gemini Context Caching: when a request carries a large stable `cachePrefix` (the approved
 * knowledge base), we create a `cachedContents` resource once (TTL 1 h) holding that prefix as
 * the system instruction, remember its name in the KV store, and reference it with
 * `cachedContent` on later calls, so those tokens are billed at the cached rate. Prefixes below
 * the model's minimum cache size, or models that don't support caching, fall back to a normal
 * call (Gemini 2.5+ still applies implicit caching to the repeated prefix).
 */

const API = "https://generativelanguage.googleapis.com/v1beta";
const CACHE_TTL_SECONDS = 3600;
/** Rough minimum for explicit caching on Flash models (1,024 tokens ≈ 4,000 characters). */
const MIN_CACHE_CHARS = 4_000;

const models = () =>
  (process.env.GEMINI_MODEL || "gemini-flash-latest,gemini-2.5-flash")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);

const key = () => process.env.GEMINI_API_KEY!;

/** Returns a cachedContents name for this model+prefix, creating it if needed; null when caching isn't possible. */
async function contextCache(model: string, prefix: string): Promise<string | null> {
  if (process.env.GEMINI_CONTEXT_CACHE === "off" || prefix.length < MIN_CACHE_CHARS) return null;
  const kvKey = `gemini-cache:${model}:${hashKey(prefix)}`;
  const known = await kvGet<string>(kvKey);
  if (known) return known;
  try {
    const created = await postJson("gemini", `${API}/cachedContents`, { "x-goog-api-key": key() }, {
      model: `models/${model}`,
      systemInstruction: { parts: [{ text: prefix }] },
      contents: [{ role: "user", parts: [{ text: "Use the cached FoodBridge reference material above when answering." }] }],
      ttl: `${CACHE_TTL_SECONDS}s`,
    });
    const name = (created as { name?: string }).name;
    if (!name) return null;
    await kvSet(kvKey, name, CACHE_TTL_SECONDS - 120);
    return name;
  } catch {
    // Too small for this model, unsupported model alias, or quota: use a normal request.
    await kvSet(kvKey, "", 600);
    return null;
  }
}

async function askModel(model: string, { system, cachePrefix, messages, maxTokens, schema }: LlmRequest): Promise<LlmResult> {
  const cached = cachePrefix ? await contextCache(model, cachePrefix) : null;
  const contents = messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));
  const body: Record<string, unknown> = {
    contents,
    generationConfig: {
      maxOutputTokens: maxTokens,
      temperature: 0.2,
      responseMimeType: "application/json",
      responseJsonSchema: jsonSchema(schema),
    },
  };
  if (cached) {
    // The cache already holds the system instruction (the prefix); per-call instructions go first in the turn list.
    body.cachedContent = cached;
    body.contents = [{ role: "user", parts: [{ text: `<instructions>\n${system}\n</instructions>` }] }, ...contents];
  } else {
    body.systemInstruction = { parts: [{ text: cachePrefix ? `${cachePrefix}\n\n${system}` : system }] };
  }
  const data = await postJson("gemini", `${API}/models/${encodeURIComponent(model)}:generateContent`, { "x-goog-api-key": key() }, body);
  const text: string | undefined = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("");
  if (!text) throw new Error(`gemini returned no text (${data?.candidates?.[0]?.finishReason ?? data?.promptFeedback?.blockReason ?? "unknown"})`);
  const u = data?.usageMetadata ?? {};
  return {
    data: parseJson(text),
    model,
    usage: { inputTokens: u.promptTokenCount ?? 0, outputTokens: u.candidatesTokenCount ?? 0, cachedTokens: u.cachedContentTokenCount ?? 0 },
  };
}

export const gemini: Provider = {
  id: "gemini",
  label: "Gemini (Google)",
  ready: () => !!process.env.GEMINI_API_KEY,
  model: () => models()[0],
  async ask(req) {
    // The free tier is often briefly overloaded (503/429) on one model, so try the next model first.
    let last: unknown = null;
    for (const model of models()) {
      try {
        return await askModel(model, req);
      } catch (error) {
        last = error;
        if (!(error instanceof ProviderError && (error.status === 429 || error.status >= 500))) throw error;
      }
    }
    throw last;
  },
};

/** Gemini text embeddings (used by RAG when GEMINI_API_KEY is set). */
export async function geminiEmbed(texts: string[], dimensions: number, taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY") {
  const model = process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001";
  const data = await postJson("gemini", `${API}/models/${model}:batchEmbedContents`, { "x-goog-api-key": key() }, {
    requests: texts.map((text) => ({ model: `models/${model}`, content: { parts: [{ text }] }, taskType, outputDimensionality: dimensions })),
  });
  return (data.embeddings as { values: number[] }[]).map((e) => e.values);
}
