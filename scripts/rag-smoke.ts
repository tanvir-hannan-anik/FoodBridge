/*
 * RAG smoke test: builds the knowledge index (semantic chunking → contextual chunks → embeddings →
 * pgvector) in a throwaway PGlite database and checks hybrid, graph and agentic retrieval plus
 * prompt compression. Uses the offline hashing embedder unless EMBEDDINGS_PROVIDER says otherwise.
 *
 *   npm run rag:test
 */
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DATABASE_DIR = path.join(mkdtempSync(path.join(os.tmpdir(), "fb-rag-")), "pg");
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
process.env.EMBEDDINGS_PROVIDER ??= "hashing";
process.env.AI_DISABLED = "true";

async function main() {
  const { knowledgeIndex, ragStatus, retrieveChunks } = await import("../src/lib/ai/retrieval");
  const { agenticRetrieve } = await import("../src/lib/ai/retrieval/agentic-rag");
  const { graphifyContext, knowledgePrefix, tokenSavings, estimateTokens } = await import("../src/lib/ai/optimize");
  const { graphTriples } = await import("../src/lib/ai/retrieval/graph-rag");

  const index = await knowledgeIndex();
  const status = await ragStatus();
  console.log("status", status);
  if (status.vectorBackend !== "pgvector") throw new Error("pgvector did not load");
  if (!status.chunks) throw new Error("no chunks indexed");

  const checks: [string, string, string][] = [
    ["How do I donate food?", "donor", "donate-how"],
    ["what happens when food expires", "ngo", "safety"],
    ["how do I link WhatsApp", "donor", "chat-apps"],
  ];
  for (const [q, role, expectDoc] of checks) {
    const hits = await retrieveChunks(q, role as "donor", 5);
    const ok = hits.some((h) => h.docId === expectDoc);
    console.log(ok ? "PASS" : "FAIL", q, "→", hits.map((h) => `${h.docId}(${h.via.join("+")})`).join(", "));
    if (!ok) process.exitCode = 1;
  }

  // Graph RAG bridges wording gaps: "brings" is an alias of Delivery, whose neighbour is Volunteer.
  const { graphSearch } = await import("../src/lib/ai/retrieval/graph-rag");
  const graphHits = graphSearch(index.graph, "who brings the food to the NGO", [...index.chunks.values()].map((c) => ({ id: c.id, text: `${c.title}. ${c.content}` })), 8);
  const graphOk = graphHits.some((h) => h.id.startsWith("volunteer#"));
  console.log(graphOk ? "PASS" : "FAIL", "graph RAG: who brings the food →", graphHits.map((h) => h.id).join(", "));
  if (!graphOk) process.exitCode = 1;

  const agentic = await agenticRetrieve("How do I donate food and when does it expire?", "donor");
  console.log("agentic trace", agentic.trace);
  if (!agentic.chunks.some((c) => c.docId === "donate-how") || !agentic.chunks.some((c) => c.docId === "safety")) {
    console.log("FAIL agentic multi-query");
    process.exitCode = 1;
  } else console.log("PASS agentic multi-query");

  console.log("triples", graphTriples(index.graph, "who delivers the donation?").slice(0, 5));
  const ctx = graphifyContext("donate food", agentic.chunks, index.graph, 200);
  console.log(`graphify ${ctx.tokensBefore} → ${ctx.tokensAfter} tokens`);
  console.log(`knowledge prefix ≈ ${estimateTokens(knowledgePrefix())} tokens`);
  console.log("savings", tokenSavings());
  if (ctx.tokensAfter >= ctx.tokensBefore) process.exitCode = 1;
  console.log(process.exitCode ? "RAG smoke: FAILED" : "RAG smoke: OK");
  process.exit();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
