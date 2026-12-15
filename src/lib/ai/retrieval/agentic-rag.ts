import "server-only";

import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import * as z from "zod";
import type { Role } from "@/db/schema";
import { aiEnabled, askStructured } from "../llm";
import { knowledgeIndex, retrieveChunks, type RetrievedChunk } from "./index";
import { expandEntities } from "./graph-rag";
import { entitiesIn, labelOf } from "./knowledge-graph";

/*
 * Agentic RAG: multi-step retrieval as its own LangGraph, run inside the assistant's `retrieve` node.
 *
 *   START → plan → retrieve → grade ─┬─ enough / out of rounds ─→ END
 *                                    └─ missing ─→ rewrite → retrieve (max MAX_ROUNDS)
 *
 *   plan     compound questions are split into ≤3 focused sub-queries (LLM; rule-based without AI)
 *   retrieve each sub-query runs hybrid retrieval (vector + graph + keyword, fused)
 *   grade    the model checks whether the chunks answer the question; without AI a score threshold
 *   rewrite  a new query for what's missing; without AI, query expansion with knowledge-graph neighbours
 */

const MAX_ROUNDS = 2;
const KEEP = 6;

const State = Annotation.Root({
  question: Annotation<string>(),
  role: Annotation<Role>(),
  queries: Annotation<string[]>(),
  chunks: Annotation<RetrievedChunk[]>({ reducer: (a, b) => merge(a, b), default: () => [] }),
  round: Annotation<number>({ reducer: (_, b) => b, default: () => 0 }),
  sufficient: Annotation<boolean>({ reducer: (_, b) => b, default: () => false }),
  trace: Annotation<string[]>({ reducer: (a, b) => [...a, ...b], default: () => [] }),
});
type S = typeof State.State;

/** Keeps first-seen order (retrieve interleaves sub-queries, later rounds append); repeats add their score. */
function merge(a: RetrievedChunk[], b: RetrievedChunk[]) {
  const byId = new Map(a.map((c) => [c.id, c]));
  for (const c of b) {
    const old = byId.get(c.id);
    byId.set(c.id, old ? { ...old, score: old.score + c.score, via: [...new Set([...old.via, ...c.via])] } : c);
  }
  return [...byId.values()];
}

const isCompound = (q: string) => q.split(/\s+/).length > 14 || /\b(and|also|plus|then)\b|\?.+\?|এবং|আর/.test(q);

async function plan(s: S): Promise<Partial<S>> {
  if (!isCompound(s.question)) return { queries: [s.question], trace: ["plan: single query"] };
  if (aiEnabled()) {
    try {
      const out = await askStructured(z.object({ queries: z.array(z.string()).min(1).max(3) }), {
        system: "Split the user's question about the FoodBridge platform into at most 3 short, self-contained search queries (one per distinct topic). Keep the user's language.",
        messages: [{ role: "user", content: s.question }],
        maxTokens: 400,
      });
      return { queries: out.queries, trace: [`plan: ${out.queries.length} sub-queries (LLM)`] };
    } catch {
      /* fall through to rules */
    }
  }
  const parts = s.question.split(/\?|\b(?:and|also)\b|এবং/).map((p) => p.trim()).filter((p) => p.split(/\s+/).length >= 2).slice(0, 3);
  return { queries: parts.length ? parts : [s.question], trace: [`plan: ${parts.length || 1} sub-queries (rules)`] };
}

async function retrieve(s: S): Promise<Partial<S>> {
  const results = await Promise.all(s.queries.map((q) => retrieveChunks(q, s.role, 8)));
  // Diversify each sub-query's list (one chunk per document first, repeats after), then interleave
  // (1st of each sub-query, then 2nd…) so every sub-question is covered in the top results.
  const diverse = results.map((list) => {
    const seen = new Set<string>();
    const first = list.filter((c) => !seen.has(c.docId) && seen.add(c.docId));
    return [...first, ...list.filter((c) => !first.includes(c))];
  });
  const taken = new Set<string>();
  const interleaved = Array.from({ length: 8 }, (_, rank) => diverse.map((r) => r[rank]).filter(Boolean))
    .flat()
    .filter((c) => !taken.has(c.id) && taken.add(c.id));
  return { chunks: interleaved, round: s.round + 1, trace: [`retrieve round ${s.round + 1}: ${s.queries.join(" | ")}`] };
}

async function grade(s: S): Promise<Partial<S>> {
  const top = s.chunks.slice(0, KEEP);
  if (!top.length) return { sufficient: false, trace: ["grade: nothing found"] };
  if (aiEnabled() && s.round < MAX_ROUNDS) {
    try {
      const out = await askStructured(z.object({ sufficient: z.boolean(), missing: z.string().nullable() }), {
        system: "You check search results for a help assistant. Do the excerpts contain what's needed to answer the question? If not, say briefly what is missing.",
        messages: [{ role: "user", content: `Question: ${s.question}\n\n${top.map((c) => `[${c.title}] ${c.content.slice(0, 300)}`).join("\n\n")}` }],
        maxTokens: 300,
      });
      return { sufficient: out.sufficient, queries: out.missing ? [out.missing] : s.queries, trace: [`grade: ${out.sufficient ? "sufficient" : `missing “${out.missing}”`} (LLM)`] };
    } catch {
      /* fall through */
    }
  }
  // Without AI: confident when the best chunk was found by at least two retrievers.
  const sufficient = top[0].via.length >= 2 || s.round >= MAX_ROUNDS;
  return { sufficient, trace: [`grade: ${sufficient ? "sufficient" : "weak"} (rules)`] };
}

async function rewrite(s: S): Promise<Partial<S>> {
  if (aiEnabled()) {
    try {
      const out = await askStructured(z.object({ query: z.string() }), {
        system: "Rewrite the search query so it finds the missing information in a FoodBridge help centre. Use platform words (donor, NGO, volunteer, donation, pickup, delivery, expiry, matching).",
        messages: [{ role: "user", content: `Original question: ${s.question}\nMissing: ${s.queries.join("; ")}` }],
        maxTokens: 200,
      });
      return { queries: [out.query], trace: [`rewrite: “${out.query}” (LLM)`] };
    } catch {
      /* fall through */
    }
  }
  const { graph } = await knowledgeIndex();
  const { weights } = expandEntities(graph, entitiesIn(s.question));
  const expansion = [...weights.keys()].map(labelOf).join(" ");
  return { queries: [`${s.question} ${expansion}`.trim()], trace: [`rewrite: graph expansion → ${expansion || "(none)"}`] };
}

const agenticRag = new StateGraph(State)
  .addNode("plan", plan)
  .addNode("retrieve", retrieve)
  .addNode("grade", grade)
  .addNode("rewrite", rewrite)
  .addEdge(START, "plan")
  .addEdge("plan", "retrieve")
  .addEdge("retrieve", "grade")
  .addConditionalEdges("grade", (s: S) => (s.sufficient || s.round >= MAX_ROUNDS ? "done" : "again"), { done: END, again: "rewrite" })
  .addEdge("rewrite", "retrieve")
  .compile();

/** Multi-step retrieval for one assistant question. Returns the best chunks and a trace of the steps taken. */
export async function agenticRetrieve(question: string, role: Role) {
  const out = await agenticRag.invoke({ question, role, queries: [] }, { recursionLimit: 12 });
  return { chunks: out.chunks.slice(0, KEEP), trace: out.trace };
}
