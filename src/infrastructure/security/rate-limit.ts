/**
 * In-memory sliding-window rate limiter.
 * Applies to single-instance Node.js/Next.js deployments.
 * For multi-instance deployments, move rate limiting to Redis or the reverse proxy.
 */

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const buckets = new Map<string, number[]>();
const MAX_KEYS_BEFORE_SWEEP = 5000;

function getKey(bucket: string, key: string): string {
  return `${bucket}:${key}`;
}

function pruneExpired(timestamps: number[], cutoff: number): number[] {
  let firstValid = 0;
  while (firstValid < timestamps.length && timestamps[firstValid] <= cutoff) {
    firstValid++;
  }
  return firstValid === 0 ? timestamps : timestamps.slice(firstValid);
}

function maybeSweep(nowMs: number, maxWindowMs: number): void {
  if (buckets.size < MAX_KEYS_BEFORE_SWEEP) return;
  const cutoff = nowMs - maxWindowMs;
  for (const [k, list] of buckets.entries()) {
    const fresh = pruneExpired(list, cutoff);
    if (fresh.length === 0) {
      buckets.delete(k);
    } else {
      buckets.set(k, fresh);
    }
  }
}

export function checkRateLimit(
  bucket: string,
  key: string,
  limit: number,
  windowMs: number,
  nowMs: number = Date.now()
): RateLimitResult {
  const composite = getKey(bucket, key);
  const cutoff = nowMs - windowMs;
  const fresh = pruneExpired(buckets.get(composite) ?? [], cutoff);

  if (fresh.length === 0) {
    buckets.delete(composite);
  } else {
    buckets.set(composite, fresh);
  }

  if (fresh.length >= limit) {
    const oldest = fresh[0];
    const retryAfterMs = Math.max(1000, oldest + windowMs - nowMs);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
    };
  }

  return {
    allowed: true,
    remaining: Math.max(0, limit - fresh.length),
    retryAfterSeconds: 0,
  };
}

export function recordRateLimitHit(
  bucket: string,
  key: string,
  windowMs: number,
  nowMs: number = Date.now()
): void {
  maybeSweep(nowMs, windowMs);
  const composite = getKey(bucket, key);
  const cutoff = nowMs - windowMs;
  const fresh = pruneExpired(buckets.get(composite) ?? [], cutoff);
  fresh.push(nowMs);
  buckets.set(composite, fresh);
}

export function consumeRateLimit(
  bucket: string,
  key: string,
  limit: number,
  windowMs: number,
  nowMs: number = Date.now()
): RateLimitResult {
  const check = checkRateLimit(bucket, key, limit, windowMs, nowMs);
  if (!check.allowed) {
    return check;
  }
  recordRateLimitHit(bucket, key, windowMs, nowMs);
  return {
    allowed: true,
    remaining: Math.max(0, check.remaining - 1),
    retryAfterSeconds: 0,
  };
}

export function clearRateLimitKey(bucket: string, key: string): void {
  buckets.delete(getKey(bucket, key));
}

export function resetRateLimitStore(): void {
  buckets.clear();
}
