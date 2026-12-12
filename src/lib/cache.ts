type Entry = { exp: number; value: unknown };

const mem = new Map<string, Entry>();

export function cacheGet<T>(key: string): T | undefined {
  const hit = mem.get(key);
  if (!hit) return undefined;
  if (hit.exp <= Date.now()) {
    mem.delete(key);
    return undefined;
  }
  return hit.value as T;
}

export function cacheSet<T>(key: string, value: T, ttlMs: number): T {
  mem.set(key, { exp: Date.now() + ttlMs, value });
  return value;
}

export async function cacheThrough<T>(
  key: string,
  ttlMs: number,
  load: () => Promise<T>,
): Promise<T> {
  const hit = cacheGet<T>(key);
  if (hit !== undefined) return hit;
  const value = await load();
  return cacheSet(key, value, ttlMs);
}
