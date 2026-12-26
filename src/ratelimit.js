// Fixed-window per-IP rate limiter (shared requirement: rate limits on public endpoints).
export function createRateLimiter({ limit = 60, windowMs = 60_000 } = {}) {
  const hits = new Map(); // key -> {count, resetAt}
  return function check(key, nowMs = Date.now()) {
    let entry = hits.get(key);
    if (!entry || nowMs >= entry.resetAt) {
      entry = { count: 0, resetAt: nowMs + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    // Opportunistic cleanup so the map cannot grow unbounded.
    if (hits.size > 5000) for (const [k, v] of hits) if (nowMs >= v.resetAt) hits.delete(k);
    return { allowed: entry.count <= limit, remaining: Math.max(0, limit - entry.count), resetAt: entry.resetAt, limit };
  };
}
