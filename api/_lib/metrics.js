/* ============================================================
   kernscan - API latency monitoring (p50 / p95 / p99 per route)

   Two stores:
     - a bounded in-process reservoir per route (served from /api/health
       even without a database, per warm instance);
     - an optional api_metrics table so percentiles aggregate across
       instances (admin endpoint + /api/health when a DB is attached).

   Recording never throws and never blocks a response. In tests only the
   in-memory tier is touched.
   ============================================================ */

import { hasDb, query } from "./db.js";

const RESERVOIR = 400;
const perRoute = new Map(); // route -> number[]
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
      `create table if not exists api_metrics (
         id bigserial primary key,
         route text not null,
         duration_ms real not null,
         status int,
         created_at timestamptz not null default now()
       )`,
    );
    await query(
      "create index if not exists api_metrics_created_idx on api_metrics (created_at)",
    );
    // Keep the table bounded; runs once per warm instance.
    await query(
      "delete from api_metrics where created_at < now() - interval '30 days'",
    ).catch(() => {});
  })().catch((err) => {
    schemaPromise = null;
    throw err;
  });
  return schemaPromise;
}

/** Record one request duration. Fire-and-forget friendly. */
export function recordLatency(route, durationMs, status = 200) {
  try {
    const ms = Number(durationMs);
    if (!Number.isFinite(ms) || ms < 0) return;
    const name = String(route || "unknown").slice(0, 40);
    const list = perRoute.get(name) || [];
    list.push(ms);
    if (list.length > RESERVOIR) list.shift();
    perRoute.set(name, list);

    if (process.env.VITEST) return;
    if (!hasDbSafe()) return;
    const rounded = Math.round(ms * 10) / 10;
    const code = Number(status) || 200;
    ensureSchema()
      .then(() =>
        query(
          "insert into api_metrics (route, duration_ms, status) values ($1, $2, $3)",
          [name, rounded, code],
        ),
      )
      .catch(() => {});
  } catch {
    // Monitoring must never break a request.
  }
}

/** Nearest-rank percentile of a list of numbers (already sorted copy). */
export function percentile(values, p) {
  if (!Array.isArray(values) || values.length === 0) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length) - 1;
  const idx = Math.min(sorted.length - 1, Math.max(0, rank));
  return Math.round(sorted[idx] * 10) / 10;
}

function summarize(durations) {
  if (!durations.length) return null;
  return {
    count: durations.length,
    p50: percentile(durations, 50),
    p95: percentile(durations, 95),
    p99: percentile(durations, 99),
    max: Math.round(Math.max(...durations) * 10) / 10,
  };
}

/** Per-route percentiles from the in-process reservoir. */
export function latencySnapshot() {
  const out = {};
  for (const [route, durations] of perRoute) {
    const s = summarize(durations);
    if (s) out[route] = s;
  }
  return out;
}

/** Aggregate percentiles from the api_metrics table (last `hours`). */
export async function latencySummary(hours = 24) {
  if (!hasDbSafe()) return null;
  try {
    await ensureSchema();
    const h = Math.min(24 * 30, Math.max(1, Math.round(Number(hours) || 24)));
    const rows = await query(
      `select route,
              count(*)::int as requests,
              round(percentile_cont(0.5) within group (order by duration_ms)::numeric, 1) as p50,
              round(percentile_cont(0.95) within group (order by duration_ms)::numeric, 1) as p95,
              round(percentile_cont(0.99) within group (order by duration_ms)::numeric, 1) as p99,
              round(max(duration_ms)::numeric, 1) as max_ms,
              round((count(*) filter (where status >= 500))::numeric * 100.0 / greatest(count(*), 1), 2) as error_rate
       from api_metrics
       where created_at > now() - make_interval(hours => $1)
       group by route
       order by route`,
      [h],
    );
    return rows;
  } catch {
    return null;
  }
}

/** Test helper. */
export function resetLatency() {
  perRoute.clear();
  schemaPromise = null;
}
