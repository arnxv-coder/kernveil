/* ============================================================
   kernscan - Postgres storage (Neon serverless driver).

   Optional at runtime: with no DATABASE_URL (or POSTGRES_URL) the
   app still works - scans are simply not saved and rate limits fall
   back to per-instance memory. Nothing here is ever allowed to
   break a visitor's scan.
   ============================================================ */
import { neon } from "@neondatabase/serverless";

function connectionString() {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
}

let client = null;

export function hasDb() {
  return Boolean(connectionString());
}

/** The SQL client, or null when no database is configured. */
export function db() {
  if (!hasDb()) return null;
  if (!client) client = neon(connectionString());
  return client;
}

/**
 * Runs one parameterized statement and resolves to the rows array.
 * @neondatabase/serverless v1 (sql.query) resolves to rows directly, and
 * store.js / auth.js / session.js all consume it that way. Pinned by
 * tests/db.test.js so a driver upgrade cannot silently change the shape.
 */
export async function query(text, params = []) {
  const sql = db();
  if (!sql) throw new Error("No database is configured (DATABASE_URL).");
  return sql.query(text, params);
}
