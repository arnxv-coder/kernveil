/* ============================================================
   kernscan - idempotency keys for write endpoints

   A client sends `Idempotency-Key: <8..128 chars>` (once per logical
   operation; retries reuse the same key). The first call runs and its
   JSON result is stored for 24 hours; a replay with the same key
   returns the stored result without repeating the side effect.

   Storage: in-process Map plus an idempotency_keys table when a
   database is attached, so retries that land on another serverless
   instance still dedupe. Storage failures fall back to running the
   operation (never blocks the request).
   ============================================================ */

import { hasDb, query } from "./db.js";

const TTL_MS = 24 * 60 * 60 * 1000;
const MEM_MAX = 500;
const mem = new Map(); // scope:key -> { value, expiresAt }
let schemaPromise = null;

function hasDbSafe() {
  try {
    return Boolean(hasDb());
  } catch {
    return false;
  }
}

function ensureSchema() {
  if (schemaPromise) return schemaPromise;
  schemaPromise = (async () => {
    await query(
      `create table if not exists idempotency_keys (
         scope text not null,
         key text not null,
         response jsonb not null,
         created_at timestamptz not null default now(),
         primary key (scope, key)
       )`,
    );
    // Keep the table bounded; runs once per warm instance.
    await query(
      "delete from idempotency_keys where created_at < now() - interval '48 hours'",
    ).catch(() => {});
  })().catch((err) => {
    schemaPromise = null;
    throw err;
  });
  return schemaPromise;
}

/** Extract a valid Idempotency-Key from the header or request body. */
export function idempotencyKeyFrom(req, raw) {
  const headers = (req && req.headers) || {};
  const rawKey =
    headers["idempotency-key"] ||
    headers["Idempotency-Key"] ||
    (raw && typeof raw.idempotency_key === "string" ? raw.idempotency_key : "");
  if (typeof rawKey !== "string") return "";
  const key = rawKey.trim();
  return /^[A-Za-z0-9_.:-]{8,128}$/.test(key) ? key : "";
}

function memGet(k) {
  const hit = mem.get(k);
  if (!hit) return { hit: false };
  if (hit.expiresAt <= Date.now()) {
    mem.delete(k);
    return { hit: false };
  }
  return { hit: true, value: hit.value };
}

function memSet(k, value) {
  if (mem.has(k)) mem.delete(k);
  mem.set(k, { value, expiresAt: Date.now() + TTL_MS });
  while (mem.size > MEM_MAX) mem.delete(mem.keys().next().value);
}

/**
 * Run fn() at most once per (scope, key). Without a key it just runs fn().
 * Returns whatever fn() returned (including { error } validation results).
 */
export async function runIdempotent(scope, key, fn) {
  if (!key) return fn();
  const cacheKey = `${scope}:${key}`;

  const local = memGet(cacheKey);
  if (local.hit) return local.value;

  if (hasDbSafe() && !process.env.VITEST) {
    try {
      await ensureSchema();
      const rows = await query(
        `select response from idempotency_keys
          where scope = $1 and key = $2 and created_at > now() - interval '24 hours'`,
        [scope, key],
      );
      if (rows[0] && rows[0].response !== undefined) {
        memSet(cacheKey, rows[0].response);
        return rows[0].response;
      }
    } catch {
      // Storage unavailable: proceed without cross-instance dedupe.
    }
  }

  const value = await fn();
  memSet(cacheKey, value);

  if (hasDbSafe() && !process.env.VITEST) {
    try {
      await ensureSchema();
      await query(
        `insert into idempotency_keys (scope, key, response)
         values ($1, $2, $3::jsonb)
         on conflict (scope, key) do update
           set response = excluded.response, created_at = now()`,
        [scope, key, JSON.stringify(value)],
      );
    } catch {
      // Best-effort persistence.
    }
  }
  return value;
}

/** Test helper. */
export function clearIdempotencyMemory() {
  mem.clear();
  schemaPromise = null;
}
