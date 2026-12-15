import "server-only";

import { cosine, embed } from "./embeddings";
import { splitSentences } from "./sentences";

export { splitSentences };

/*
 * Variable-size semantic chunking. A fixed-size splitter cuts articles mid-rule; instead we:
 *   1. split an article into sentences / list items,
 *   2. embed each one,
 *   3. start a new chunk where the similarity between neighbouring sentences drops below the
 *      article's own 30th percentile (a topic shift), or the chunk would pass MAX_CHARS,
 *   4. merge chunks shorter than MIN_CHARS into their neighbour.
 * So chunk sizes vary with the content: a list of rules stays together, a new topic starts fresh.
 */

export const MIN_CHARS = 180;
export const MAX_CHARS = 900;

function percentile(values: number[], p: number) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

export async function semanticChunk(text: string): Promise<string[]> {
  const sentences = splitSentences(text);
  if (sentences.length <= 2 || text.length <= MAX_CHARS / 2) return [text.trim()];
  const { vectors } = await embed(sentences, "document");
  const sims = sentences.slice(1).map((_, i) => cosine(vectors[i], vectors[i + 1]));
  const threshold = percentile(sims, 0.3);

  const chunks: string[][] = [[sentences[0]]];
  for (let i = 1; i < sentences.length; i++) {
    const current = chunks[chunks.length - 1];
    const length = current.join(" ").length;
    const topicShift = sims[i - 1] < threshold && length >= MIN_CHARS;
    if (topicShift || length + sentences[i].length > MAX_CHARS) chunks.push([sentences[i]]);
    else current.push(sentences[i]);
  }
  // Merge fragments that are too short to stand alone.
  const merged: string[] = [];
  for (const c of chunks.map((c) => c.join("\n"))) {
    if (merged.length && (c.length < MIN_CHARS || merged[merged.length - 1].length < MIN_CHARS) && merged[merged.length - 1].length + c.length <= MAX_CHARS * 1.3) {
      merged[merged.length - 1] += `\n${c}`;
    } else merged.push(c);
  }
  return merged;
}
