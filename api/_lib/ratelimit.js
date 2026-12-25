/* ============================================================
   kernscan - shared per-key rate limiter

   Uses the durable rate_limits table through store.hitLimit when a
   database is attached (shared across serverless instances), and a
   per-instance sliding window otherwise. Same { blocked, retryMins }
   shape as hitLimit.
   ============================================================ */

import { hasDb } from "./db.js";
import { hitLimit } from "./store.js";

const buckets = new Map(); // key -> [timestamps]
const MAX_KEYS = 5000;

function clientIp(req) {
  const headers = (req && req.headers) || {};
  const fwd = String(headers["x-forwarded-for"] || headers["X-Forwarded-For"] || "");
  const first = fwd.split(",")[0].trim();
  return first || String(headers["x-real-ip"] || "").trim() || "unknown";
}

function memoryHit(key, max, windowMs) {
  const now = Date.now();
  const list = (buckets.get(key) || []).filter((t) => now - t < windowMs);
  list.push(now);
  buckets.set(key, list);
  if (buckets.size > MAX_KEYS) {
    const oldest = buckets.keys().next().value;
    buckets.delete(oldest);
  }
  const count = list.length;
  const blocked = count > max;
  const retryMins = blocked
    ? Math.max(1, Math.ceil((list[0] + windowMs - now) / 60000))
    : 0;
  return { blocked, retryMins, count, max };
}

export function rateLimitMemory(key, max, windowMs) {
  return memoryHit(key, max, windowMs);
}

export async function rateLimit(key, max, windowMs) {
  try {
    if (hasDb()) {
      const out = await hitLimit(key, max, windowMs);
      if (out && typeof out.blocked === "boolean") return out;
    }
  } catch {
    // Fall through to the per-instance limiter.
  }
  return memoryHit(key, max, windowMs);
}

/** Test helper. */
export function clearRateLimitMemory() {
  buckets.clear();
}

export { clientIp };
