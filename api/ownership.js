/* ============================================================
   kernscan — /api/ownership
   Issues an ownership token for a domain and verifies that the
   domain's owner has published it as a DNS TXT record at
   _kernscan-verify.<host>. Active scanning of a third-party
   domain requires this proof; the free preview path stays open
   for anyone who just wants to see what is public.
   ============================================================ */

import { rejectCrossOrigin } from "./_lib/originGuard.js";
import { issueOwnershipToken, verifyOwnership } from "./_lib/ownership.js";
import { instrument, logEvent } from "./_lib/log.js";

async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Use POST." });
  }
  if (rejectCrossOrigin(req, res)) return;

  let host;
  let token;
  try {
    const raw = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    host = typeof raw.host === "string" ? raw.host.trim() : "";
    token = typeof raw.token === "string" ? raw.token.trim() : "";
  } catch {
    return res.status(400).json({ error: "Malformed request." });
  }

  // Issue: caller supplies only the host; we return a token to publish.
  if (host && !token) {
    try {
      const issued = issueOwnershipToken(host);
      logEvent("info", "ownership_token_issued", { host });
      return res.status(200).json({
        ok: true,
        token: issued.token,
        ttlSeconds: issued.ttlSeconds,
        txtName: issued.txtName,
      });
    } catch {
      return res.status(400).json({ error: "That host cannot be used." });
    }
  }

  // Verify: caller supplies host + token; we check DNS TXT.
  if (host && token) {
    const result = await verifyOwnership(host, token);
    logEvent("info", "ownership_verified", { host, verified: result.verified });
    if (result.verified) {
      return res.status(200).json({ ok: true, verified: true, host });
    }
    return res.status(400).json({ ok: false, verified: false, reason: result.reason });
  }

  return res.status(400).json({ error: "Malformed request." });
}

export default instrument("ownership", handler);
