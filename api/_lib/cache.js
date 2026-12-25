/* ============================================================
   kernscan - cache layer (Redis via Upstash REST, memory fallback)

   Two tiers, one interface:
     - Upstash Redis over its REST API when UPSTASH_REDIS_REST_URL and
       UPSTASH_REDIS_REST_TOKEN are set (no client library, no TCP
       sockets - works in serverless functions and is shared across
       instances).
     - A small per-instance LRU fallback so a cold start without Redis
       still gets repeat-hit savings.

   Cache misses, timeouts and provider errors all degrade to "no cached
   value"; callers never have to guard them and nothing here throws.
   ============================================================ */

const MEM_MAX = 500;
const mem = new Map(); // key -> { value, expiresAt }
const REDIS_TIMEOUT_MS = 800;

function upstash() {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return { url: String(url).replace(/\/+$/, ""), token };
}

function memGet(key) {
  const hit = mem.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    mem.delete(key);
    return null;
  }
  return hit.value;
}

function memSet(key, value, ttlSeconds) {
  if (mem.has(key)) mem.delete(key);
  mem.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  while (mem.size > MEM_MAX) {
    mem.delete(mem.keys().next().value);
  }
}

/** JSON value for key, or null. Never throws. */
export async function cacheGet(key) {
  const store = upstash();
  if (store) {
    try {
      const res = await fetch(`${store.url}/get/${encodeURIComponent(key)}`, {
        headers: { Authorization: `Bearer ${store.token}` },
        signal: AbortSignal.timeout(REDIS_TIMEOUT_MS),
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data && typeof data.result === "string") {
          try {
            return JSON.parse(data.result);
          } catch {
            return null;
          }
        }
        if (data && data.result !== undefined) return data.result;
        return null;
      }
    } catch {
      // Redis unavailable: fall through to the per-instance cache.
    }
  }
  return memGet(key);
}

/** Store a JSON value for ttlSeconds. Never throws. */
export async function cacheSet(key, value, ttlSeconds = 60) {
  const ttl = Math.max(1, Math.round(Number(ttlSeconds) || 60));
  memSet(key, value, ttl);
  const store = upstash();
  if (!store) return;
  try {
    await fetch(`${store.url}/set/${encodeURIComponent(key)}?EX=${ttl}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${store.token}` },
      body: JSON.stringify(value),
      signal: AbortSignal.timeout(REDIS_TIMEOUT_MS),
    });
  } catch {
    // Best-effort; the memory tier still holds the value.
  }
}

export async function cacheDelete(key) {
  mem.delete(key);
  const store = upstash();
  if (!store) return;
  try {
    await fetch(`${store.url}/del/${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${store.token}` },
      signal: AbortSignal.timeout(REDIS_TIMEOUT_MS),
    });
  } catch {
    // Ignore.
  }
}

/** Test helper: drop the in-process tier. */
export function clearMemoryCache() {
  mem.clear();
}
