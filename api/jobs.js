/* ============================================================
   kernscan - /api/jobs
   Worker endpoint for the durable job queue. Triggered by the daily
   Vercel cron (vercel.json) or manually:

     GET/POST /api/jobs   Authorization: Bearer <CRON_SECRET>
                          (or x-admin-secret: <ADMIN_SECRET>)

   Drains up to 10 due jobs. Returns counts only (no payloads).
   ============================================================ */

import crypto from "node:crypto";
import { drainJobs } from "./_lib/jobs.js";
import { JOB_HANDLERS } from "./_lib/leadJobs.js";
import { instrument, logEvent } from "./_lib/log.js";

function safeEqual(a, b) {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function authorized(req) {
  const headers = (req && req.headers) || {};
  const auth = String(headers.authorization || "");
  const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  const admin = String(headers["x-admin-secret"] || "");
  const cron = process.env.CRON_SECRET || "";
  const adminSecret = process.env.ADMIN_SECRET || "";
  if (cron && bearer && safeEqual(bearer, cron)) return true;
  if (adminSecret && admin && safeEqual(admin, adminSecret)) return true;
  return false;
}

async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed." });
  }
  if (!process.env.CRON_SECRET && !process.env.ADMIN_SECRET) {
    return res.status(503).json({ error: "Job worker is not configured.", code: "NO_WORKER_SECRET" });
  }
  if (!authorized(req)) {
    return res.status(401).json({ error: "Unauthorized." });
  }
  const summary = await drainJobs(JOB_HANDLERS, { limit: 10 });
  logEvent("info", "jobs_drained", summary);
  return res.status(200).json({ ok: true, ...summary });
}

export default instrument("jobs", handler);
