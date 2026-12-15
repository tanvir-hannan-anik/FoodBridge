import { entitiesIn, entityCounts, labelOf, type KnowledgeGraph, type Relation } from "./knowledge-graph";

/*
 * Graph RAG: retrieval by walking the knowledge graph instead of by text similarity.
 *   1. find the concepts the question mentions (seed entities),
 *   2. expand one hop to their strongest neighbours (edge weight, domain relations first),
 *   3. score each chunk by the seeds (1.0) and neighbours (≤0.5) it mentions.
 * This finds chunks that never repeat the question's words, e.g. "who brings the food?" →
 * seed `delivery` → neighbour `volunteer` → the volunteering article.
 */

export type GraphHit = { id: string; score: number; entities: string[] };

export function expandEntities(graph: KnowledgeGraph, seeds: string[], perSeed = 4) {
  const weights = new Map<string, number>(seeds.map((s) => [s, 1]));
  const paths: Relation[] = [];
  for (const seed of seeds) {
    // Typed domain relations first (they are rules, not co-occurrence), then the strongest co-occurrences.
    const rank = (r: Relation) => (r.label === "related_to" ? 0 : 100) + r.weight;
    const edges = [...(graph.neighbours.get(seed) ?? [])].sort((a, b) => rank(b) - rank(a)).slice(0, perSeed);
    const max = Math.max(1, ...edges.map((e) => e.weight));
    for (const edge of edges) {
      const other = edge.from === seed ? edge.to : edge.from;
      weights.set(other, Math.max(weights.get(other) ?? 0, 0.5 * (edge.weight / max)));
      paths.push(edge);
    }
  }
  return { weights, paths };
}

export function graphSearch(graph: KnowledgeGraph, query: string, chunks: { id: string; text: string }[], k = 8): GraphHit[] {
  const seeds = entitiesIn(query);
  if (!seeds.length) return [];
  const { weights } = expandEntities(graph, seeds);
  const mentions = chunks.map((c) => {
    const counts = entityCounts(c.text);
    return { id: c.id, counts, entities: [...counts.keys()] };
  });
  // IDF: a concept mentioned in nearly every chunk ("NGO") says little about which chunk answers.
  const df = new Map<string, number>();
  for (const m of mentions) for (const id of m.entities) df.set(id, (df.get(id) ?? 0) + 1);
  const idf = (id: string) => Math.log(1 + chunks.length / (df.get(id) ?? 1));
  return mentions
    .map((m) => {
      const matched = m.entities.filter((id) => weights.has(id));
      // Frequency (1 + log tf) rewards chunks that are *about* a concept; dividing by √(concepts in the
      // chunk) stops long overview articles that mention everything once from winning every query.
      const raw = matched.reduce((s, id) => s + weights.get(id)! * idf(id) * (1 + Math.log(m.counts.get(id)!)), 0);
      return { id: m.id, score: raw / Math.sqrt(m.entities.length), entities: matched };
    })
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

/** Readable triples for the concepts around a question ("Donor —posts→ Donation"). */
export function graphTriples(graph: KnowledgeGraph, query: string, max = 12): string[] {
  const { paths } = expandEntities(graph, entitiesIn(query), 5);
  const seen = new Set<string>();
  return paths
    .sort((a, b) => Number(b.label !== "related_to") - Number(a.label !== "related_to") || b.weight - a.weight)
    .map((r) => `${labelOf(r.from)} —${r.label.replace("_", " ")}→ ${labelOf(r.to)}`)
    .filter((t) => !seen.has(t) && seen.add(t))
    .slice(0, max);
}
