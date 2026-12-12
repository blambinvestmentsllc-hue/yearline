/**
 * In-memory limits for a single server process.
 * Viewer limits cover repeat lookups. The upstream limit covers cache misses,
 * which are the calls that spend a data provider's quota.
 */

export class RateLimitError extends Error {
  retryAfter: number;
  constructor(retryAfter: number) {
    super("Too many lookups. Try again shortly.");
    this.name = "RateLimitError";
    this.retryAfter = retryAfter;
  }
}

type Bucket = { tokens: number; updated: number };
const buckets = new Map<string, Bucket>();

export function takeToken(
  key: string,
  limit: number,
  windowMs: number,
): { ok: true } | { ok: false; retryAfter: number } {
  const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket) {
    if (buckets.size > 500) {
      const oldest = [...buckets.entries()].sort((a, b) => a[1].updated - b[1].updated)[0];
      if (oldest) buckets.delete(oldest[0]);
    }
    bucket = { tokens: limit, updated: now };
    buckets.set(key, bucket);
  }
  const elapsed = now - bucket.updated;
  bucket.tokens = Math.min(limit, bucket.tokens + (elapsed / windowMs) * limit);
  bucket.updated = now;
  if (bucket.tokens < 1) {
    const retryAfter = Math.max(1, Math.ceil(((1 - bucket.tokens) / limit) * (windowMs / 1000)));
    return { ok: false, retryAfter };
  }
  bucket.tokens -= 1;
  return { ok: true };
}

export function clientKey(headerStore: { get(name: string): string | null }): string {
  const forwarded = headerStore.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  if (forwarded && forwarded.length < 80 && !forwarded.includes(" ")) return forwarded;
  const real = headerStore.get("x-real-ip")?.trim() ?? "";
  if (real && real.length < 80 && !real.includes(" ")) return real;
  return "local";
}
