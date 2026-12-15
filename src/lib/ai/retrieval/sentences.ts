/** Sentences and list items, keeping list markers so the text still reads naturally. Shared by chunking and the knowledge graph. */
export function splitSentences(text: string): string[] {
  return text
    .split(/\n+/)
    .flatMap((line) => (/^\s*(-|\d+\.)\s/.test(line) ? [line.trim()] : line.split(/(?<=[.!?।])\s+(?=[A-Z"“(ঀ-৿])/)))
    .map((s) => s.trim())
    .filter(Boolean);
}
