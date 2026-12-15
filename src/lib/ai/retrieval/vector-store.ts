import "server-only";

import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { cosine, EMBEDDING_DIM, type Embedder } from "./embeddings";

/*
 * Vector database for RAG: Postgres + pgvector.
 *   - Local development: PGlite loads the pgvector extension (@electric-sql/pglite-pgvector).
 *   - Production: hosted Postgres (Neon / Supabase) with `CREATE EXTENSION vector`.
 * Table `knowledge_chunks` holds each contextualised chunk and its 768-dim embedding, with an
 * HNSW index on cosine distance. If the extension can't be created (a Postgres without pgvector),
 * the same API runs on an in-memory index, so the assistant never breaks.
 */

export type StoredChunk = {
  id: string;
  docId: string;
  title: string;
  audience: string;
  content: string;
  context: string;
  contentHash: string;
  embedder: Embedder;
  embedding: number[];
};

const VECTOR_DDL = /* sql */ `
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id text PRIMARY KEY,
  doc_id text NOT NULL,
  title text NOT NULL,
  audience text NOT NULL,
  content text NOT NULL,
  context text NOT NULL,
  content_hash text NOT NULL,
  embedder text NOT NULL,
  embedding vector(${EMBEDDING_DIM}) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS knowledge_chunks_embedding_idx ON knowledge_chunks USING hnsw (embedding vector_cosine_ops);
`;

const state = globalThis as unknown as { __fbVectorStore?: Promise<"pgvector" | "memory">; __fbMemoryChunks?: StoredChunk[] };

/** Creates the pgvector table once per process. Resolves to the backend in use. */
export function vectorBackend(): Promise<"pgvector" | "memory"> {
  return (state.__fbVectorStore ??= (async () => {
    try {
      const db = await getDb();
      for (const statement of VECTOR_DDL.split(";").map((s) => s.trim()).filter(Boolean)) await db.execute(sql.raw(statement));
      return "pgvector" as const;
    } catch (error) {
      console.warn("[rag] pgvector unavailable, using the in-memory vector index:", error instanceof Error ? error.message : error);
      return "memory" as const;
    }
  })());
}

const toVector = (v: number[]) => `[${v.map((x) => x.toFixed(6)).join(",")}]`;

/** id → content hash + embedder of what is stored, to skip unchanged chunks when re-indexing. */
export async function storedFingerprints(): Promise<Map<string, string>> {
  if ((await vectorBackend()) === "memory") return new Map((state.__fbMemoryChunks ?? []).map((c) => [c.id, `${c.contentHash}:${c.embedder}`]));
  const db = await getDb();
  const { rows } = await db.execute<{ id: string; fp: string }>(sql`SELECT id, content_hash || ':' || embedder AS fp FROM knowledge_chunks`);
  return new Map(rows.map((r) => [r.id, r.fp]));
}

export async function upsertChunks(chunks: StoredChunk[], keepIds: string[]) {
  if ((await vectorBackend()) === "memory") {
    const byId = new Map((state.__fbMemoryChunks ?? []).map((c) => [c.id, c]));
    for (const c of chunks) byId.set(c.id, c);
    state.__fbMemoryChunks = [...byId.values()].filter((c) => keepIds.includes(c.id));
    return;
  }
  const db = await getDb();
  for (const c of chunks) {
    await db.execute(sql`
      INSERT INTO knowledge_chunks (id, doc_id, title, audience, content, context, content_hash, embedder, embedding, updated_at)
      VALUES (${c.id}, ${c.docId}, ${c.title}, ${c.audience}, ${c.content}, ${c.context}, ${c.contentHash}, ${c.embedder}, ${toVector(c.embedding)}::vector, now())
      ON CONFLICT (id) DO UPDATE SET doc_id = EXCLUDED.doc_id, title = EXCLUDED.title, audience = EXCLUDED.audience,
        content = EXCLUDED.content, context = EXCLUDED.context, content_hash = EXCLUDED.content_hash,
        embedder = EXCLUDED.embedder, embedding = EXCLUDED.embedding, updated_at = now()`);
  }
  if (keepIds.length) {
    await db.execute(sql`DELETE FROM knowledge_chunks WHERE NOT (id = ANY(${`{${keepIds.join(",")}}`}::text[]))`);
  }
}

export type VectorHit = Omit<StoredChunk, "embedding" | "contentHash"> & { similarity: number };

/** Nearest chunks by cosine similarity (pgvector `<=>` operator, HNSW index). */
export async function searchVectors(query: number[], embedder: Embedder, k = 8): Promise<VectorHit[]> {
  if ((await vectorBackend()) === "memory") {
    return (state.__fbMemoryChunks ?? [])
      .filter((c) => c.embedder === embedder)
      .map(({ embedding, ...chunk }) => {
        const { contentHash, ...hit } = chunk;
        void contentHash; // stored for change detection, not returned
        return { ...hit, similarity: cosine(query, embedding) };
      })
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, k);
  }
  const db = await getDb();
  const { rows } = await db.execute<{ id: string; doc_id: string; title: string; audience: string; content: string; context: string; embedder: Embedder; similarity: number }>(sql`
    SELECT id, doc_id, title, audience, content, context, embedder, 1 - (embedding <=> ${toVector(query)}::vector) AS similarity
    FROM knowledge_chunks WHERE embedder = ${embedder}
    ORDER BY embedding <=> ${toVector(query)}::vector LIMIT ${k}`);
  return rows.map((r) => ({ id: r.id, docId: r.doc_id, title: r.title, audience: r.audience, content: r.content, context: r.context, embedder: r.embedder, similarity: Number(r.similarity) }));
}

export async function vectorStats() {
  const backend = await vectorBackend();
  if (backend === "memory") return { backend, chunks: state.__fbMemoryChunks?.length ?? 0 };
  const db = await getDb();
  const { rows } = await db.execute<{ n: number; embedder: string | null }>(sql`SELECT count(*)::int AS n, max(embedder) AS embedder FROM knowledge_chunks`);
  return { backend, chunks: rows[0]?.n ?? 0, embedder: rows[0]?.embedder ?? null };
}
