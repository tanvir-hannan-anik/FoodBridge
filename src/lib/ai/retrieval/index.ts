import "server-only";

import type { Role } from "@/db/schema";
import { hashKey } from "../llm/json";
import { KNOWLEDGE, type KnowledgeDoc } from "../knowledge";
import { retrieve as keywordRetrieve } from "../rag";
import { semanticChunk } from "./chunking";
import { contextualizeChunk, templateContext } from "./contextual";
import { activeEmbedder, embed, embedQuery } from "./embeddings";
import { graphSearch } from "./graph-rag";
import { buildKnowledgeGraph, type KnowledgeGraph } from "./knowledge-graph";
import { searchVectors, storedFingerprints, upsertChunks, vectorBackend, vectorStats, type StoredChunk } from "./vector-store";

/*
 * Retrieval pipeline for the assistant (Segment 24). Indexing, once per process and only for
 * changed chunks:
 *
 *   KNOWLEDGE articles → semantic chunking → contextual preface → embeddings → pgvector
 *                                          ↘ knowledge graph (entities + relations)
 *
 * Retrieval (`retrieveChunks`) runs three retrievers and merges them with Reciprocal Rank Fusion:
 *   vector (naive RAG: embed → nearest neighbours) · graph (Graph RAG) · keyword (BM25, rag.ts)
 * The agentic loop around this (plan → retrieve → grade → rewrite) is in agentic-rag.ts.
 */

export type RetrievedChunk = {
  id: string;
  docId: string;
  title: string;
  audience: KnowledgeDoc["audience"];
  content: string;
  context: string;
  score: number;
  via: ("vector" | "graph" | "keyword")[];
};

type IndexState = { chunks: Map<string, Omit<RetrievedChunk, "score" | "via">>; graph: KnowledgeGraph; embedder: string };
const g = globalThis as unknown as { __fbRagIndex?: Promise<IndexState>; __fbRagEmbedder?: string };

async function buildIndex(): Promise<IndexState> {
  const pieces: Omit<StoredChunk, "embedding" | "embedder">[] = [];
  for (const doc of KNOWLEDGE) {
    const parts = await semanticChunk(doc.body);
    for (const [i, content] of parts.entries()) {
      const id = `${doc.id}#${i}`;
      pieces.push({ id, docId: doc.id, title: doc.title, audience: doc.audience, content, context: "", contentHash: hashKey(`${doc.title}\n${content}`) });
    }
  }
  const embedder = activeEmbedder();
  const stored = await storedFingerprints();
  const changed = pieces.filter((p) => stored.get(p.id) !== `${p.contentHash}:${embedder}`);
  if (changed.length) {
    for (const p of changed) p.context = await contextualizeChunk(KNOWLEDGE.find((d) => d.id === p.docId)!, p.content);
    const { vectors, embedder: used } = await embed(changed.map((p) => `${p.context}\n${p.content}`), "document");
    await upsertChunks(changed.map((p, i) => ({ ...p, embedder: used, embedding: vectors[i] })), pieces.map((p) => p.id));
  }
  for (const p of pieces) if (!p.context) p.context = templateContext(KNOWLEDGE.find((d) => d.id === p.docId)!, p.content);
  return {
    chunks: new Map(pieces.map((p) => [p.id, { id: p.id, docId: p.docId, title: p.title, audience: p.audience as KnowledgeDoc["audience"], content: p.content, context: p.context }])),
    graph: buildKnowledgeGraph(KNOWLEDGE.map((d) => `${d.title}. ${d.body}`)),
    embedder,
  };
}

/** The (cached) index; rebuilt when the embedding provider changes. */
export function knowledgeIndex(): Promise<IndexState> {
  if (g.__fbRagEmbedder !== activeEmbedder()) {
    g.__fbRagEmbedder = activeEmbedder();
    g.__fbRagIndex = buildIndex().catch((error) => {
      g.__fbRagIndex = undefined;
      g.__fbRagEmbedder = undefined;
      throw error;
    });
  }
  return g.__fbRagIndex!;
}

/** Reciprocal Rank Fusion: combines ranked lists without having to calibrate their scores. */
export function reciprocalRankFusion(lists: { name: RetrievedChunk["via"][number]; ids: string[] }[], k = 60) {
  const fused = new Map<string, { score: number; via: RetrievedChunk["via"] }>();
  for (const { name, ids } of lists) {
    ids.forEach((id, rank) => {
      const entry = fused.get(id) ?? { score: 0, via: [] };
      entry.score += 1 / (k + rank + 1);
      entry.via.push(name);
      fused.set(id, entry);
    });
  }
  return fused;
}

/** Top `k` chunks for one query, preferring articles written for this role. */
export async function retrieveChunks(query: string, role: Role, k = 5): Promise<RetrievedChunk[]> {
  const index = await knowledgeIndex();
  const { vector, embedder } = await embedQuery(query);
  const vectorIds = (await searchVectors(vector, embedder, 10)).map((h) => h.id);
  const graphIds = graphSearch(index.graph, query, [...index.chunks.values()].map((c) => ({ id: c.id, text: `${c.title}. ${c.content}` })), 10).map((h) => h.id);
  const keywordDocs = keywordRetrieve(query, role, 4).map((d) => d.id);
  const keywordIds = [...index.chunks.values()].filter((c) => keywordDocs.includes(c.docId)).sort((a, b) => keywordDocs.indexOf(a.docId) - keywordDocs.indexOf(b.docId)).map((c) => c.id);

  const fused = reciprocalRankFusion([
    { name: "vector", ids: vectorIds },
    { name: "graph", ids: graphIds },
    { name: "keyword", ids: keywordIds },
  ]);
  return [...fused.entries()]
    .map(([id, f]) => {
      const chunk = index.chunks.get(id);
      if (!chunk) return null;
      const boost = chunk.audience === role ? 1.2 : chunk.audience === "all" ? 1 : 0.9;
      return { ...chunk, score: f.score * boost, via: f.via };
    })
    .filter((c): c is RetrievedChunk => c !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

/** For the admin AI panel and /docs: what the RAG stack is running on. */
export async function ragStatus() {
  const index = await knowledgeIndex().catch(() => null);
  return {
    embedder: activeEmbedder(),
    vectorBackend: await vectorBackend(),
    ...(await vectorStats()),
    graph: index ? { nodes: index.graph.nodes.length, edges: index.graph.edges.length } : null,
  };
}

export { graphTriples } from "./graph-rag";
