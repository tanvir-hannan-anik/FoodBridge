import "server-only";

/*
 * Cache / key-value store (Segment 24).
 *
 * Production: Redis through the Upstash REST protocol, which Vercel KV / Upstash Redis expose
 * (KV_REST_API_URL + KV_REST_API_TOKEN, or UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN).
 * It works from serverless functions without a TCP connection pool.
 * Local development: an in-process Map with TTLs, so nothing extra is needed.
 *
 * Used for: shared rate limits across server instances, Gemini context-cache names, the
 * embedding cache for RAG, the weather API cache and the IoT live stream cursor.
 */

type Entry = { value: string; expiresAt: number };
const memory = ((globalThis as unknown as { __fbKv?: Map<string, Entry> }).__fbKv ??= new Map());

function redisConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

export function kvBackend(): "redis" | "memory" {
  return redisConfig() ? "redis" : "memory";
}

/** Runs one Redis command over REST. Returns null (and falls back to memory) on any failure. */
async function redis(command: (string | number)[]): Promise<unknown> {
  const cfg = redisConfig();
  if (!cfg) return undefined;
  try {
    const res = await fetch(cfg.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(2_000),
      cache: "no-store",
    });
    if (!res.ok) return undefined;
    return ((await res.json()) as { result?: unknown }).result ?? null;
  } catch {
    return undefined;
  }
}

function memGet(key: string) {
  const e = memory.get(key);
  if (!e) return null;
  if (e.expiresAt < Date.now()) {
    memory.delete(key);
    return null;
  }
  return e.value;
}

export async function kvGet<T>(key: string): Promise<T | null> {
  const remote = await redis(["GET", key]);
  const raw = remote === undefined ? memGet(key) : (remote as string | null);
  if (raw == null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function kvSet(key: string, value: unknown, ttlSeconds: number) {
  const raw = JSON.stringify(value);
  const remote = await redis(["SET", key, raw, "EX", Math.max(1, Math.round(ttlSeconds))]);
  if (remote === undefined) memory.set(key, { value: raw, expiresAt: Date.now() + ttlSeconds * 1000 });
}

export async function kvDel(key: string) {
  const remote = await redis(["DEL", key]);
  if (remote === undefined) memory.delete(key);
}

/** Read-through cache: returns the cached value or computes, stores and returns it. */
export async function kvRemember<T>(key: string, ttlSeconds: number, compute: () => Promise<T>): Promise<T> {
  const hit = await kvGet<T>(key);
  if (hit !== null) return hit;
  const value = await compute();
  await kvSet(key, value, ttlSeconds);
  return value;
}

/**
 * Fixed-window counter shared by every server instance (Redis INCR + EXPIRE). True when this hit
 * makes more than `max` in the current window. Falls back to memory without Redis.
 */
export async function kvRateLimited(key: string, max: number, windowSeconds: number) {
  const bucket = `rl:${key}:${Math.floor(Date.now() / 1000 / windowSeconds)}`;
  const count = await redis(["INCR", bucket]);
  if (typeof count === "number") {
    if (count === 1) await redis(["EXPIRE", bucket, windowSeconds]);
    return count > max;
  }
  const n = Number(memGet(bucket) ?? 0) + 1;
  memory.set(bucket, { value: String(n), expiresAt: Date.now() + windowSeconds * 1000 });
  return n > max;
}
