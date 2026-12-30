/* ============================================================
   kernscan — /api/findings
   List, read and update evidence-backed findings for the
   signed-in user. Findings are produced by /api/scan scans
   (fail/warn checks are converted to findings) and carry a
   stable id, lifecycle state and full remediation detail.

     GET  /api/findings?asset=&state=          -> list findings
     GET  /api/findings?id=<id>                -> read one finding
     POST /api/findings/<id>/lifecycle {state} -> update lifecycle state
   ============================================================ */

import { sessionUser } from "./_lib/session.js";
import { listFindings, getFinding, updateFindingLifecycle } from "./_lib/findings.js";
import { rejectCrossOrigin } from "./_lib/originGuard.js";
import { instrument, logEvent } from "./_lib/log.js";

const VALID_STATES = new Set([
  "open",
  "fixed_pending_verification",
  "verified_fixed",
  "reopened",
  "dismissed",
]);

async function requireUser(req, res) {
  const user = await sessionUser(req);
  if (!user) {
    res.status(401).json({ error: "Sign in first.", code: "UNAUTHENTICATED" });
    return null;
  }
  return user;
}

async function handler(req, res) {
  if (req.method !== "GET" && rejectCrossOrigin(req, res)) return;

  const user = await requireUser(req, res);
  if (!user) return;

  const url = new URL(req.url, "http://localhost");
  const segments = url.pathname.split("/").filter(Boolean);
  // segments: ["api", "findings", ...rest]
  const rest = segments.slice(2);

  // GET /api/findings?id=<id>
  if (req.method === "GET" && rest.length === 0) {
    const id = url.searchParams.get("id") || undefined;
    const asset = url.searchParams.get("asset") || undefined;
    const state = url.searchParams.get("state") || undefined;

    if (state && !VALID_STATES.has(state)) {
      return res.status(400).json({ error: "Invalid lifecycle state.", code: "INVALID_STATE" });
    }

    if (id) {
      const finding = await getFinding(id);
      if (!finding) {
        return res.status(404).json({ error: "Finding not found.", code: "NOT_FOUND" });
      }
      logEvent("info", "finding_read", { user: user.email, findingId: id });
      return res.status(200).json({ finding });
    }

    const findings = await listFindings({ asset, state });
    logEvent("info", "findings_listed", {
      user: user.email,
      asset,
      state,
      count: findings.length,
    });
    return res.status(200).json({ findings, count: findings.length });
  }

  // POST /api/findings/<id>/lifecycle {state}
  if (req.method === "POST" && rest.length >= 2 && rest[1] === "lifecycle") {
    const id = rest[0];
    const user2 = await requireUser(req, res);
    if (!user2) return;

    let body;
    try {
      body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    } catch {
      return res.status(400).json({ error: "Malformed request." });
    }

    const state = body.state;
    if (!state || !VALID_STATES.has(state)) {
      return res.status(400).json({ error: "Invalid lifecycle state.", code: "INVALID_STATE" });
    }

    const existing = await getFinding(id);
    if (!existing) {
      return res.status(404).json({ error: "Finding not found.", code: "NOT_FOUND" });
    }

    const updated = await updateFindingLifecycle(id, {
      state,
      note: body.note || null,
    });
    logEvent("info", "finding_lifecycle_updated", {
      user: user2.email,
      findingId: id,
      from: existing.lifecycle_state,
      to: state,
    });
    return res.status(200).json({ finding: updated });
  }

  return res.status(404).json({ error: "Not found.", code: "NOT_FOUND" });
}

export default instrument("findings", handler);
