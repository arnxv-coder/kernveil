/* ============================================================
   kernscan - durable background job queue (Postgres-backed)

   Heavy or retryable work (owner lead alerts, report-email retries)
   is written to the `jobs` table and drained by a worker instead of
   running inline on the request path:

     - enqueueJob(kind, payload) inserts a queued row;
     - drainJobs(handlers, {limit}) atomically claims up to `limit`
       due jobs (FOR UPDATE SKIP LOCKED, so concurrent instances never
       process the same job twice), runs the matching handler and marks
       it done; failures are retried with exponential backoff up to
       3 attempts before being parked as `failed`.

   Drains are triggered opportunistically after the response via
   waitUntil(...) and by the daily /api/jobs cron. When no database is
   attached, enqueueJob returns null and callers fall back to inline
   work, so nothing silently disappears.
   ============================================================ */

import { hasDb, query } from "./db.js";

const MAX_ATTEMPTS = 3;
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
      `create table if not exists jobs (
         id bigserial primary key,
         kind text not null,
         payload jsonb not null default '{}'::jsonb,
         status text not null default 'queued',
         attempts int not null default 0,
         run_after timestamptz not null default now(),
         last_error text,
         created_at timestamptz not null default now(),
         updated_at timestamptz not null default now()
       )`,
    );
    await query(
      "create index if not exists jobs_queue_idx on jobs (status, run_after, id)",
    );
    // Prune finished jobs older than a week once per warm instance.
    await query(
      "delete from jobs where status in ('done','failed') and updated_at < now() - interval '7 days'",
    ).catch(() => {});
  })().catch((err) => {
    schemaPromise = null;
    throw err;
  });
  return schemaPromise;
}

/** Queue a job. Returns its id, or null when the queue is unavailable. */
export async function enqueueJob(kind, payload = {}) {
  if (!hasDbSafe()) return null;
  if (process.env.VITEST) return null;
  try {
    await ensureSchema();
    const rows = await query(
      `insert into jobs (kind, payload) values ($1, $2::jsonb) returning id`,
      [String(kind), JSON.stringify(payload || {})],
    );
    return rows[0] ? rows[0].id : null;
  } catch (e) {
    console.warn(`[jobs] enqueue failed: ${String((e && e.message) || e).slice(0, 160)}`);
    return null;
  }
}

async function claimJobs(kinds, limit) {
  const safeLimit = Math.min(10, Math.max(1, Number(limit) || 2));
  const kindsList = kinds.length ? kinds : [""];
  const rows = await query(
    `update jobs
        set status = 'running', attempts = attempts + 1, updated_at = now()
      where id in (
        select id from jobs
         where status = 'queued' and run_after <= now() and kind = any($1::text[])
         order by id
         limit $2
         for update skip locked
      )
      returning id, kind, payload, attempts`,
    [kindsList, safeLimit],
  );
  return rows || [];
}

async function finishJob(id, attempts, error) {
  if (!error) {
    await query(
      "update jobs set status = 'done', last_error = null, updated_at = now() where id = $1",
      [id],
    );
    return;
  }
  const message = String((error && error.message) || error).slice(0, 400);
  const exhausted = Number(attempts) >= MAX_ATTEMPTS;
  // Backoff: 1 minute after attempt 1, 5 minutes after attempt 2.
  const delayMins = Math.max(1, Number(attempts) || 1) === 1 ? 1 : 5;
  await query(
    `update jobs
        set status = $2,
            last_error = $3,
            run_after = case when $2 = 'queued' then now() + make_interval(mins => $4) else run_after end,
            updated_at = now()
      where id = $1`,
    [id, exhausted ? "failed" : "queued", message, delayMins],
  );
}

/**
 * Process up to `limit` due jobs whose kind has a handler.
 * Returns { processed, succeeded, failed }. Never throws.
 */
export async function drainJobs(handlers, { limit = 2, kinds } = {}) {
  const summary = { processed: 0, succeeded: 0, failed: 0 };
  if (!hasDbSafe() || process.env.VITEST) return summary;
  const kindList = Array.isArray(kinds) ? kinds : Object.keys(handlers || {});
  if (!kindList.length) return summary;
  try {
    await ensureSchema();
    const jobs = await claimJobs(kindList, limit);
    for (const job of jobs) {
      summary.processed += 1;
      const handler = handlers && handlers[job.kind];
      if (typeof handler !== "function") {
        await finishJob(job.id, job.attempts, new Error(`no handler for ${job.kind}`)).catch(() => {});
        summary.failed += 1;
        continue;
      }
      try {
        await handler(job.payload || {}, job);
        await finishJob(job.id, job.attempts, null).catch(() => {});
        summary.succeeded += 1;
      } catch (err) {
        await finishJob(job.id, job.attempts, err).catch(() => {});
        summary.failed += 1;
      }
    }
  } catch (e) {
    console.warn(`[jobs] drain failed: ${String((e && e.message) || e).slice(0, 160)}`);
  }
  return summary;
}

/** Schedule a drain without holding up the response (Vercel waitUntil when available). */
export async function scheduleDrain(handlers, opts = {}) {
  const task = drainJobs(handlers, opts).catch(() => {});
  try {
    const mod = await import("@vercel/functions");
    if (mod && typeof mod.waitUntil === "function") {
      mod.waitUntil(task);
      return;
    }
  } catch {
    // Not running in a Vercel request context; let the promise settle in-process.
  }
  task.catch(() => {});
}

/** Test helper. */
export function resetJobsSchema() {
  schemaPromise = null;
}
