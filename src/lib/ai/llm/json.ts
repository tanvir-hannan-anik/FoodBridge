import * as z from "zod";
import { ProviderError } from "./types";

export const TIMEOUT_MS = 45_000;

/** JSON Schema for the prompt/response format (without the `$schema` key some APIs reject). */
export function jsonSchema(schema: z.ZodType) {
  const out = z.toJSONSchema(schema) as Record<string, unknown>;
  delete out.$schema;
  return out;
}

/** Models without native structured output get the schema in the system prompt. */
export function withSchema(system: string, schema: z.ZodType) {
  return `${system}\n\nReply with ONLY one JSON object (no markdown, no code fences) that matches this JSON Schema:\n${JSON.stringify(jsonSchema(schema))}`;
}

/**
 * Parses a JSON reply, tolerating code fences, text around the object and the `<think>…</think>`
 * reasoning block that local reasoning models (DeepSeek-R1, Qwen QwQ) put before the answer.
 */
export function parseJson(text: string): unknown {
  const clean = text.replace(/<think>[\s\S]*?<\/think>/g, "");
  const start = clean.indexOf("{");
  const end = clean.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object in reply");
  return JSON.parse(clean.slice(start, end + 1));
}

export async function postJson(provider: string, url: string, headers: Record<string, string>, body: unknown, timeoutMs = TIMEOUT_MS) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new ProviderError(provider, res.status, await res.text().catch(() => ""));
  return res.json();
}

/** Short stable hash for cache keys (FNV-1a, 32-bit, hex). */
export function hashKey(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}
