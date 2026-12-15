import "server-only";

import * as z from "zod";
import { aiEnabled, askStructured } from "../llm";
import type { KnowledgeDoc } from "../knowledge";

/*
 * Contextual RAG (Anthropic's "contextual retrieval"): before a chunk is embedded, it gets a short
 * preface situating it in its article, so a chunk like "You can cancel until pickup." still
 * retrieves for "can a donor cancel a donation?". Both the vector and keyword indexes see
 * `context + chunk`.
 *
 *   CONTEXTUAL_RAG=llm   the model writes the preface (the whole article is the cached prompt
 *                        prefix, so each chunk only pays for its own tokens)
 *   default              a deterministic preface from the article title, audience and opening
 */

const AUDIENCE: Record<KnowledgeDoc["audience"], string> = {
  all: "everyone",
  donor: "donors",
  ngo: "NGOs",
  volunteer: "volunteers",
  admin: "the FoodBridge team",
};

export function templateContext(doc: KnowledgeDoc, chunk: string) {
  const opening = doc.body.split(/(?<=[.!?])\s/)[0].slice(0, 160);
  const isOpening = doc.body.startsWith(chunk.slice(0, 40));
  return `From the FoodBridge article “${doc.title}” (for ${AUDIENCE[doc.audience]}).${isOpening ? "" : ` The article begins: ${opening}`}`;
}

export async function contextualizeChunk(doc: KnowledgeDoc, chunk: string): Promise<string> {
  if (process.env.CONTEXTUAL_RAG !== "llm" || !aiEnabled()) return templateContext(doc, chunk);
  try {
    const out = await askStructured(z.object({ context: z.string().max(400) }), {
      cachePrefix: `<document title="${doc.title}">\n${doc.body}\n</document>`,
      system: "Give a short context (one or two sentences) that situates the chunk below within the document above, to improve search retrieval of the chunk. Answer only with the context.",
      messages: [{ role: "user", content: `<chunk>\n${chunk}\n</chunk>` }],
      maxTokens: 300,
    });
    return out.context;
  } catch {
    return templateContext(doc, chunk);
  }
}
