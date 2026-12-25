/* ============================================================
   kernscan - weekly advanced-scan quota (Premium or Deep).

   One bucket per identity (a verified email, or the network when
   nobody is signed in), resetting every 7 days. Postgres is the
   shared counter when it is available; the in-memory map keeps the
   limit working on a single instance without a database.
   ============================================================ */
import { hasDb, query } from "./db.js";
import { hitLimit } from "./store.js";
import { WEEK_MS } from "./plans.js";

/**
 * Increments a 7-day sliding window in an in-memory map. Exported for
 * tests; `now` is injectable so a week can pass instantly.
 */
export function bumpWeeklyWindow(buckets, key, max, now = Date.now()) {
  const bucket = buckets.get(key);
  if (!bucket || now - bucket.start >= WEEK_MS) {
    buckets.set(key, { start: now, count: 1 });
    // Opportunistic cleanup so the map cannot grow without bound.
    if (buckets.size > 5000) {
      for (const [k, v] of buckets) if (now - v.start >= WEEK_MS) buckets.delete(k);
    }
    return { blocked: false, count: 1, retryMins: 0 };
  }
  bucket.count += 1;
  const blocked = bucket.count > max;
  return {
    blocked,
    count: bucket.count,
    retryMins: blocked ? Math.max(1, Math.ceil((bucket.start + WEEK_MS - now) / 60000)) : 0,
  };
}

const MEMORY = new Map();

export async function getDeepUsage(key) {
  if (hasDb()) {
    try {
      const rows = await query(
        `select count from rate_limits where key = $1 and window_start > now() - interval '7 days'`,
        [key],
      );
      return rows[0] ? Number(rows[0].count) : 0;
    } catch {
      /* fall through to memory */
    }
  }
  const bucket = MEMORY.get(key);
  if (!bucket || Date.now() - bucket.start >= WEEK_MS) return 0;
  return bucket.count;
}
export async function takeDeepQuota(key, max) {
  if (hasDb()) {
    try {
      return await hitLimit(key, max, WEEK_MS);
    } catch {
      /* database down: the in-memory limit still applies */
    }
  }
  return bumpWeeklyWindow(MEMORY, key, max);
}
