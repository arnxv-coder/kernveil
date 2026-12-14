/* ============================================================
   Kernveil - durable side of the scanner: saved scans, leads and
   shared rate-limit buckets.

   Every function is best-effort. Callers keep working when the
   database is missing or down; nothing here throws into a scan.
   ============================================================ */
import { hasDb, query } from "./db.js";

export async function saveScan({ host, score, grade, totals, checks }) {
  if (!hasDb()) return null;
  const rows = await query(
    `insert into scans (host, score, grade, totals, checks)
     values ($1, $2, $3, $4::jsonb, $5::jsonb)
     returning id`,
    [host, score, grade, JSON.stringify(totals || {}), JSON.stringify(checks || [])]
  );
  return rows[0] ? rows[0].id : null;
}

export async function saveLead({ email, host, scanId, ref }) {
  if (!hasDb()) return null;
  const rows = await query(
    `insert into leads (email, host, scan_id, ref)
     values ($1, $2, $3, $4)
     returning id`,
    [email, host, scanId || null, ref || null]
  );
  return rows[0] ? rows[0].id : null;
}

/**
 * Adds one person to the monitoring waitlist. Re-submitting the same address
 * updates their plan choice, so the table stays one row per person.
 */
export async function saveWaitlist({ name, domain, email, plan, billing, ref }) {
  if (!hasDb()) return null;
  const rows = await query(
    `insert into monitoring_waitlist (name, domain, email, plan, billing, ref)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (email) do update set
       name = excluded.name,
       domain = excluded.domain,
       plan = excluded.plan,
       billing = excluded.billing,
       ref = coalesce(excluded.ref, monitoring_waitlist.ref),
       updated_at = now()
     returning id`,
    [name, domain, email, plan, billing, ref || null]
  );
  return rows[0] ? rows[0].id : null;
}

export async function listLeads(limit = 100, offset = 0) {
  if (!hasDb()) return [];
  return query(
    `select l.id, l.email, l.host, l.ref, l.created_at, l.scan_id, s.score, s.grade
     from leads l left join scans s on s.id = l.scan_id
     order by l.created_at desc
     limit $1 offset $2`,
    [limit, offset]
  );
}

export async function listScans(limit = 100, offset = 0) {
  if (!hasDb()) return [];
  return query(
    `select id, host, score, grade, totals, created_at
     from scans
     order by created_at desc
     limit $1 offset $2`,
    [limit, offset]
  );
}

export async function getScan(id) {
  if (!hasDb()) return null;
  const rows = await query(
    `select id, host, score, grade, totals, checks, created_at from scans where id = $1`,
    [id]
  );
  return rows[0] || null;
}

/**
 * Increments the bucket for `key` and reports whether it is over `max`
 * within `windowMs`. One atomic upsert, so it is correct across instances.
 */
export async function hitLimit(key, max, windowMs) {
  const rows = await query(
    `insert into rate_limits (key, window_start, count)
     values ($1, now(), 1)
     on conflict (key) do update set
       count = case when rate_limits.window_start <= now() - make_interval(secs => $2) then 1 else rate_limits.count + 1 end,
       window_start = case when rate_limits.window_start <= now() - make_interval(secs => $2) then now() else rate_limits.window_start end
     returning count, window_start`,
    [key, windowMs / 1000]
  );
  const row = rows[0] || { count: 1, window_start: new Date() };
  const start = row.window_start instanceof Date ? row.window_start.getTime() : Date.parse(row.window_start);
  const count = Number(row.count) || 1;
  const blocked = count > max;
  const retryMins = blocked ? Math.max(1, Math.ceil((start + windowMs - Date.now()) / 60000)) : 0;
  return { blocked, retryMins, count, max };
}

/** The plan attached to a subscriber email, or null when there is none. */
export async function getPlan(email) {
  if (!hasDb()) return null;
  const rows = await query(`select plan from subscribers where email = $1`, [email]);
  return rows[0] ? rows[0].plan : null;
}

/** Creates or changes a subscriber's plan. Used by scripts/set-plan.mjs. */
export async function setPlan(email, plan) {
  if (!hasDb()) return null;
  const rows = await query(
    `insert into subscribers (email, plan, updated_at)
     values ($1, $2, now())
     on conflict (email) do update set plan = excluded.plan, updated_at = now()
     returning email, plan`,
    [email, plan]
  );
  return rows[0] || null;
}

export async function listSubscribers(limit = 100, offset = 0) {
  if (!hasDb()) return [];
  return query(
    `select email, plan, updated_at from subscribers order by updated_at desc limit $1 offset $2`,
    [limit, offset]
  );
}

/** One anonymous Web Vitals sample. */
export async function saveVital({ name, value, path, vp }) {
  if (!hasDb()) return null;
  return query(
    `insert into vitals (name, value, path, viewport)
     values ($1, $2, $3, $4)`,
    [name, value, path, vp]
  );
}

/** Per-metric summary for the admin page (default: the last 7 days). */
export async function vitalSummary(days = 7) {
  if (!hasDb()) return [];
  return query(
    `select name,
            count(*)::int as samples,
            round(avg(value)::numeric, 1) as avg,
            round((percentile_cont(0.75) within group (order by value))::numeric, 1) as p75,
            round(max(value)::numeric, 1) as max
     from vitals
     where created_at > now() - make_interval(days => $1)
     group by name
     order by name`,
    [days]
  );
}
