import type { RetrievedChunk } from "../retrieval";
import { graphTriples } from "../retrieval/graph-rag";
import { entitiesIn, labelOf, type KnowledgeGraph } from "../retrieval/knowledge-graph";
import { caveman, compressionEnabled } from "./caveman";
import { estimateTokens, recordSavings } from "./tokens";

/*
 * Graphify — graph-based prompt compression. Named after the graphify knowledge-graph tool the
 * team uses to give coding agents a compact map of this repository (graphify-out/), and applying
 * the same idea at runtime to the assistant's context:
 *
 *   - the highest-ranked chunks stay as (Caveman-compressed) text, within a token budget;
 *   - lower-ranked chunks are replaced by the knowledge-graph facts they contain
 *     ("Volunteer —performs→ Pickup"), which carry the relationships in a fraction of the tokens;
 *   - a small <knowledge_graph> block of triples around the question's concepts is added, so
 *     the model sees how the concepts connect without reading every article.
 */

export type CompressedContext = { text: string; sources: string[]; tokensBefore: number; tokensAfter: number };

export function graphifyContext(question: string, chunks: RetrievedChunk[], graph: KnowledgeGraph, budgetTokens = 900): CompressedContext {
  const raw = chunks.map((c) => `<doc title="${c.title}">\n${c.content}\n</doc>`).join("\n");
  if (!compressionEnabled()) return { text: raw, sources: chunks.map((c) => c.title), tokensBefore: estimateTokens(raw), tokensAfter: estimateTokens(raw) };

  const parts: string[] = [];
  let used = 0;
  for (const [i, c] of chunks.entries()) {
    const body = caveman(c.content);
    const cost = estimateTokens(body);
    if (i === 0 || used + cost <= budgetTokens) {
      parts.push(`<doc index="${i}" title="${c.title}">\n${body}\n</doc>`);
      used += cost;
    } else {
      // Over budget: keep only the facts this chunk contributes, as graph triples.
      const ids = entitiesIn(c.content);
      const facts = graph.edges
        .filter((e) => e.label !== "related_to" && ids.includes(e.from) && ids.includes(e.to))
        .map((e) => `${labelOf(e.from)} —${e.label}→ ${labelOf(e.to)}`);
      parts.push(`<doc index="${i}" title="${c.title}" compressed="graph">${facts.length ? facts.join("; ") : ids.map(labelOf).join(", ")}</doc>`);
    }
  }
  const triples = graphTriples(graph, question);
  if (triples.length) parts.push(`<knowledge_graph>\n${triples.join("\n")}\n</knowledge_graph>`);
  const text = parts.join("\n");
  recordSavings("graphify", raw, text);
  return { text, sources: chunks.map((c) => c.title), tokensBefore: estimateTokens(raw), tokensAfter: estimateTokens(text) };
}
