export function createRateLimiter({ limit, windowMs }) {
  const buckets = new Map();
  return function check(key, now = Date.now()) {
    const current = buckets.get(key);
    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return { allowed: true, remaining: limit - 1, retryAfterSeconds: 0 };
    }
    current.count += 1;
    if (current.count <= limit) return { allowed: true, remaining: limit - current.count, retryAfterSeconds: 0 };
    return { allowed: false, remaining: 0, retryAfterSeconds: Math.ceil((current.resetAt - now) / 1000) };
  };
}
