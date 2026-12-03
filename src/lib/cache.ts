interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const cacheStore = new Map<string, CacheEntry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();

/**
 * In-memory TTL cache with request deduplication and stale-if-error fallback
 * so transient rate limits (e.g. HTTP 429) degrade gracefully.
 */
export async function getCachedOrFetch<T>(
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>
): Promise<{ data: T; cached: boolean; stale: boolean }> {
  const now = Date.now();
  const existing = cacheStore.get(key) as CacheEntry<T> | undefined;

  if (existing && existing.expiresAt > now) {
    return { data: existing.value, cached: true, stale: false };
  }

  const running = inFlight.get(key) as Promise<T> | undefined;
  if (running) {
    const data = await running;
    return { data, cached: true, stale: false };
  }

  const promise = (async () => {
    try {
      const fresh = await fetcher();
      cacheStore.set(key, { value: fresh, expiresAt: Date.now() + ttlMs });
      return fresh;
    } catch (err) {
      if (existing) {
        return existing.value;
      }
      throw err;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, promise);
  const data = await promise;
  const isStale = Boolean(existing && existing.value === data && existing.expiresAt <= Date.now());
  return { data, cached: false, stale: isStale };
}
