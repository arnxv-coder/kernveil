import { rejectCrossOrigin } from "./_lib/originGuard.js";

/* ============================================================
   kernscan - /api/vitals
   Accepts one Core Web Vitals sample from the browser and stores it
   when a database is configured. Always answers 204: a monitoring
   endpoint must never surface an error to a visitor.
   ============================================================ */
import { hasDb } from "./_lib/db.js";
import { saveVital } from "./_lib/store.js";
import { instrument } from "./_lib/log.js";

const METRICS = new Set(["LCP", "INP", "CLS", "FCP", "TTFB"]);
const MAX_BODY = 1024;
// Best-effort per-instance cap so one client cannot flood the table.
const WINDOW_MS = 60 * 1000;
const MAX_PER_WINDOW = 60;
const BUCKETS = new Map();

function clientKey(req) {
  const real = req.headers["x-real-ip"];
  if (typeof real === "string" && real.length) return real;
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length) return fwd.split(",").pop().trim();
  return "unknown";
}

function rateLimited(key) {
  const now = Date.now();
  const bucket = BUCKETS.get(key);
  if (!bucket || now - bucket.start > WINDOW_MS) {
    BUCKETS.set(key, { start: now, count: 1 });
    return false;
  }
  bucket.count += 1;
  return bucket.count > MAX_PER_WINDOW;
}

async function handler(req, res) {
  if (req.method === "POST" && rejectCrossOrigin(req, res)) return;
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).end();
  }
  if (rateLimited(clientKey(req))) return res.status(204).end();

  let raw = req.body;
  if (raw && typeof raw === "object" && !Buffer.isBuffer(raw)) raw = JSON.stringify(raw);
  let data;
  try {
    data = JSON.parse(String(raw || "").slice(0, MAX_BODY));
  } catch {
    return res.status(204).end();
  }
  if (!data || typeof data !== "object") return res.status(204).end();

  const name = String(data.name || "");
  const value = Number(data.value);
  const path = String(data.path || "/").slice(0, 64);
  const vp = data.vp === "mobile" ? "mobile" : "desktop";
  // 600000 ms is a minute - beyond that the sample is garbage, not slow.
  if (!METRICS.has(name) || !Number.isFinite(value) || value < 0 || value > 600000) {
    return res.status(204).end();
  }

  if (hasDb()) {
    try {
      await saveVital({ name, value, path, vp });
    } catch (e) {
      console.warn(`[vitals] could not save: ${String(e && e.message ? e.message : e).slice(0, 160)}`);
    }
  }
  return res.status(204).end();
}

export default instrument("vitals", handler);
