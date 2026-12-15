import { KNOWLEDGE } from "../knowledge";
import { caveman } from "./caveman";

/*
 * Token optimisation for LLM calls (Segment 24):
 *   caveman.ts   token-slimming compression of reference text
 *   graphify.ts  graph-based context compression (chunks → knowledge-graph triples over budget)
 *   tokens.ts    token estimates + savings counters
 * Prompt caching itself happens in the providers (llm/anthropic.ts, llm/gemini.ts); this module
 * builds the stable prefix they cache.
 */

let prefix: string | null = null;

/**
 * The whole approved knowledge base, Caveman-compressed, as ONE stable string. It is identical on
 * every call, so it is the `cachePrefix` that Anthropic prompt caching and Gemini context caching
 * store; per-question retrieval then points the model at the most relevant parts.
 */
export function knowledgePrefix() {
  prefix ??= `<approved_knowledge_base>\n${KNOWLEDGE.map((d) => `## ${d.title} [${d.audience}]\n${caveman(d.body, "caveman-prefix")}`).join("\n\n")}\n</approved_knowledge_base>`;
  return prefix;
}

export { caveman, compressionEnabled } from "./caveman";
export { graphifyContext } from "./graphify";
export { estimateTokens, tokenSavings } from "./tokens";
