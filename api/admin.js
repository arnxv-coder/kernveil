/* ============================================================
   kernscan - /api/admin
   Internal access to saved scans and leads. Requires ADMIN_SECRET
   in the x-admin-secret header; not linked from the public app.

   GET  ?resource=leads&limit=50&offset=0
   GET  ?resource=scans&limit=50&offset=0
   GET  ?resource=vitals
   GET  ?resource=latency&hours=24
   GET  ?resource=scan&id=<uuid>
   POST { host }   -> re-scan now (also saved)
   ============================================================ */
import { isAdmin } from "./_lib/adminAuth.js";
import { hasDb } from "./_lib/db.js";
import { getScan, hitLimit, listLeads, listScans, saveScan, vitalSummary } from "./_lib/store.js";
import { scanHost } from "./_lib/scanCore.js";
import { rejectCrossOrigin } from "./_lib/originGuard.js";
import { latencySnapshot, latencySummary } from "./_lib/metrics.js";
import { instrument } from "./_lib/log.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* Failed-secret limiter: shared when the database is available, in-memory otherwise. */
const FAIL_WINDOW_MS = 60 * 1000;
const MAX_FAILURES = 10;
const FAILURES = new Map();

function clientIp(req) {
  const real = req.headers["x-real-ip"];
  if (real) return String(real).trim();
  const forwarded = String(req.headers["x-forwarded-for"] || "");
  const parts = forwarded.split(",").map((s) => s.trim()).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : "unknown";
}

function memoryFailure(key) {
  const now = Date.now();
  const bucket = FAILURES.get(key);
  if (!bucket || now - bucket.start > FAIL_WINDOW_MS) {
    FAILURES.set(key, { start: now, count: 1 });
    // Opportunistic cleanup so the map cannot grow without bound.
    if (FAILURES.size > 5000) {
      for (const [k, v] of FAILURES) if (now - v.start > FAIL_WINDOW_MS) FAILURES.delete(k);
    }
    return false;
  }
  bucket.count += 1;
  return bucket.count > MAX_FAILURES;
}

async function tooManyFailures(ip) {
  const key = `admin-fail:${ip}`;
  if (hasDb()) {
    try {
      const result = await hitLimit(key, MAX_FAILURES, FAIL_WINDOW_MS);
      return result.blocked;
    } catch (e) {
      console.warn(`[admin] shared rate limit unavailable: ${String(e && e.message ? e.message : e).slice(0, 160)}`);
    }
  }
  return memoryFailure(key);
}

function clampLimit(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 50;
  return Math.min(200, Math.max(1, Math.floor(n)));
}

async function handler(req, res) {
  if (req.method === "POST" && rejectCrossOrigin(req, res)) return;
  res.setHeader("Cache-Control", "no-store");
  if (!isAdmin(req)) {
    const ip = clientIp(req);
    const blocked = await tooManyFailures(ip);
    console.warn(`[admin] rejected a bad or missing secret from ${ip}`);
    if (blocked) {
      res.setHeader("Retry-After", "60");
      return res.status(429).json({ error: "Too many attempts. Try again in a minute." });
    }
    return res.status(401).json({ error: "Admin secret required." });
  }

  try {
    if (req.method === "POST") {
      const raw = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      const result = await scanHost(raw.host);
      let saved = false;
      if (result.dnsOk && hasDb()) {
        try {
          await saveScan({
            host: result.host,
            score: result.score,
            grade: result.grade,
            totals: result.totals,
            checks: result.checks,
          });
          saved = true;
        } catch (e) {
          console.warn(`[admin] could not save scan: ${String(e && e.message ? e.message : e).slice(0, 160)}`);
        }
      }
      return res.status(200).json({ ...result, saved });
    }

    if (req.method !== "GET") {
      res.setHeader("Allow", "GET, POST");
      return res.status(405).json({ error: "Use GET or POST." });
    }

    if (!hasDb()) {
      return res.status(503).json({ error: "No database is configured (DATABASE_URL)." });
    }

    const url = new URL(req.url || "/", "http://localhost");
    const resource = url.searchParams.get("resource") || "leads";
    const limit = clampLimit(url.searchParams.get("limit"));
    const offset = Math.min(1_000_000, Math.max(0, Math.floor(Number(url.searchParams.get("offset")) || 0)));

    if (resource === "leads") return res.status(200).json({ leads: await listLeads(limit, offset) });
    if (resource === "scans") return res.status(200).json({ scans: await listScans(limit, offset) });
    if (resource === "vitals") return res.status(200).json({ vitals: await vitalSummary() });
    if (resource === "latency") {
      const hours = Math.min(168, Math.max(1, Math.floor(Number(url.searchParams.get("hours")) || 24)));
      const latency = await latencySummary(hours).catch(() => null);
      return res.status(200).json({ latency, live: latencySnapshot(), hours });
    }
    if (resource === "scan") {
      const id = url.searchParams.get("id") || "";
      if (!UUID.test(id)) return res.status(400).json({ error: "A valid scan id is required." });
      const scan = await getScan(id);
      if (!scan) return res.status(404).json({ error: "Scan not found." });
      return res.status(200).json({ scan });
    }
    return res.status(400).json({ error: "Unknown resource." });
  } catch (err) {
    const message = String(err && err.message ? err.message : err).slice(0, 200);
    console.warn(`[admin] request failed: ${message}`);
    return res.status(500).json({ error: "Something went wrong on our side." });
  }
}

export default instrument("admin", handler);
