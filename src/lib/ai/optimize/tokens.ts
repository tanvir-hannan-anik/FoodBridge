/*
 * Token estimates and savings counters for prompt optimisation. Estimates avoid a tokenizer
 * dependency: ~4 characters per token for Latin text, ~2 for Bengali (multi-byte, split finer
 * by every major tokenizer).
 */

export function estimateTokens(text: string) {
  const bengali = (text.match(/[ঀ-৿]/g) ?? []).length;
  return Math.ceil((text.length - bengali) / 4 + bengali / 2);
}

type Savings = { calls: number; before: number; after: number };
const stats = ((globalThis as unknown as { __fbTokenSavings?: Record<string, Savings> }).__fbTokenSavings ??= {});

/** Records how many prompt tokens one optimiser saved (shown on /admin/insights and /docs). */
export function recordSavings(technique: string, before: string, after: string) {
  const s = (stats[technique] ??= { calls: 0, before: 0, after: 0 });
  s.calls++;
  s.before += estimateTokens(before);
  s.after += estimateTokens(after);
}

export function tokenSavings() {
  return Object.entries(stats).map(([technique, s]) => ({ technique, ...s, savedPct: s.before ? Math.round((1 - s.after / s.before) * 100) : 0 }));
}
