/* ============================================================
   Kernveil - /api/admin
   Internal access to saved scans and leads. Requires ADMIN_SECRET
   in the x-admin-secret header; not linked from the public app.

   GET  ?resource=leads&limit=50
   GET  ?resource=scans&limit=50
   GET  ?resource=scan&id=<uuid>
   POST { host }   -> re-scan now (also saved)
   ============================================================ */
import { isAdmin } from "./lib/adminAuth.js";
import { hasDb } from "./lib/db.js";
import { getScan, listLeads, listScans, saveScan, vitalSummary } from "./lib/store.js";
import { scanHost } from "./lib/scanCore.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function clampLimit(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 50;
  return Math.min(200, Math.max(1, Math.floor(n)));
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!isAdmin(req)) {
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
    return res.status(500).json({ error: message });
  }
}
