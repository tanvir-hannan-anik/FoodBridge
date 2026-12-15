import "server-only";

import { kvGet, kvSet } from "@/lib/cache/kv";
import { geminiEmbed } from "../llm/gemini";
import { hashKey, postJson } from "../llm/json";
import { ollamaEmbed } from "../llm/local";

/*
 * Text embeddings for the RAG vector store. Every embedder produces EMBEDDING_DIM-dimensional,
 * L2-normalised vectors so they fit the same pgvector column:
 *   gemini  — gemini-embedding-001 with outputDimensionality 768   (GEMINI_API_KEY)
 *   openai  — text-embedding-3-small with dimensions 768           (OPENAI_API_KEY)
 *   ollama  — nomic-embed-text (768, runs locally)                 (EMBEDDINGS_PROVIDER=ollama)
 *   hashing — feature-hashed word + character-trigram vectors; offline, deterministic fallback
 * Choose explicitly with EMBEDDINGS_PROVIDER, otherwise the first configured one is used.
 * Rows remember which embedder made them; the index is rebuilt when the embedder changes.
 */

export const EMBEDDING_DIM = 768;
export type Embedder = "gemini" | "openai" | "ollama" | "hashing";
export type EmbedKind = "document" | "query";

export function activeEmbedder(): Embedder {
  const forced = process.env.EMBEDDINGS_PROVIDER as Embedder | undefined;
  if (forced && ["gemini", "openai", "ollama", "hashing"].includes(forced)) return forced;
  if (process.env.AI_DISABLED === "true") return "hashing";
  if (process.env.GEMINI_API_KEY) return "gemini";
  if (process.env.OPENAI_API_KEY) return "openai";
  return "hashing";
}

function normalise(v: number[]) {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

/** Lowercased word tokens (English + Bangla), shared with chunking and the knowledge graph. */
export function wordTokens(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9ঀ-৿]+/g, " ")
    .split(" ")
    .filter((t) => t.length > 1);
}

/** Offline embedding: signed feature hashing of words, word bigrams and character trigrams. */
export function hashingEmbedding(text: string): number[] {
  const v = new Array<number>(EMBEDDING_DIM).fill(0);
  const words = wordTokens(text).map((w) => w.replace(/(ing|ed|es|s)$/, ""));
  const add = (feature: string, weight: number) => {
    const h = parseInt(hashKey(feature), 16);
    v[h % EMBEDDING_DIM] += (h & 0x80000000 ? -1 : 1) * weight;
  };
  words.forEach((w, i) => {
    add(`w:${w}`, 1);
    if (i > 0) add(`b:${words[i - 1]}_${w}`, 0.7);
    for (let j = 0; j + 3 <= w.length; j++) add(`c:${w.slice(j, j + 3)}`, 0.3);
  });
  return normalise(v);
}

async function openaiEmbed(texts: string[]) {
  const data = await postJson("openai", `${process.env.OPENAI_BASE_URL || "https://api.openai.com/v1"}/embeddings`, { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, {
    model: process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small",
    input: texts,
    dimensions: EMBEDDING_DIM,
  });
  return (data.data as { embedding: number[] }[]).map((d) => d.embedding);
}

async function rawEmbed(embedder: Embedder, texts: string[], kind: EmbedKind): Promise<number[][]> {
  if (embedder === "gemini") return geminiEmbed(texts, EMBEDDING_DIM, kind === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT");
  if (embedder === "openai") return openaiEmbed(texts);
  if (embedder === "ollama") return ollamaEmbed(texts);
  return texts.map(hashingEmbedding);
}

/**
 * Embeds texts with the active embedder (batched by 50). If the provider fails, falls back to
 * hashing so retrieval keeps working; the returned `embedder` says which one was used.
 */
export async function embed(texts: string[], kind: EmbedKind = "document"): Promise<{ vectors: number[][]; embedder: Embedder }> {
  const embedder = activeEmbedder();
  if (embedder === "hashing" || !texts.length) return { vectors: texts.map(hashingEmbedding), embedder: "hashing" };
  try {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += 50) out.push(...(await rawEmbed(embedder, texts.slice(i, i + 50), kind)));
    if (out.some((v) => v.length !== EMBEDDING_DIM)) throw new Error(`${embedder} returned wrong dimensions`);
    return { vectors: out.map(normalise), embedder };
  } catch (error) {
    console.warn("[rag] embedding provider failed, using hashing:", error instanceof Error ? error.message : error);
    return { vectors: texts.map(hashingEmbedding), embedder: "hashing" };
  }
}

/** Query embedding with a KV cache (repeated questions don't pay for a new embedding). */
export async function embedQuery(query: string): Promise<{ vector: number[]; embedder: Embedder }> {
  const embedder = activeEmbedder();
  const key = `emb:${embedder}:${hashKey(query)}`;
  const hit = await kvGet<number[]>(key);
  if (hit) return { vector: hit, embedder };
  const { vectors, embedder: used } = await embed([query], "query");
  if (used === embedder) await kvSet(key, vectors[0], 24 * 3600);
  return { vector: vectors[0], embedder: used };
}

export function cosine(a: number[], b: number[]) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}
