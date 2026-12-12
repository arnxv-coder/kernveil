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

export async function listLeads(limit = 100) {
  if (!hasDb()) return [];
  return query(
    `select l.id, l.email, l.host, l.ref, l.created_at, l.scan_id, s.score, s.grade
     from leads l left join scans s on s.id = l.scan_id
     order by l.created_at desc
     limit $1`,
    [limit]
  );
}

export async function listScans(limit = 100) {
  if (!hasDb()) return [];
  return query(
    `select id, host, score, grade, totals, created_at
     from scans
     order by created_at desc
     limit $1`,
    [limit]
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
  const blocked = Number(row.count) > max;
  const retryMins = blocked ? Math.max(1, Math.ceil((start + windowMs - Date.now()) / 60000)) : 0;
  return { blocked, retryMins };
}
