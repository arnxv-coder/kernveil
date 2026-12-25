import { hasDb } from "./_lib/db.js";
import { sessionUser } from "./_lib/session.js";
import { getPlan } from "./_lib/store.js";
import { takeDeepQuota, getDeepUsage } from "./_lib/deepQuota.js";
import { deepLimitFor } from "./_lib/plans.js";
import { rejectCrossOrigin } from "./_lib/originGuard.js";
import { instrument } from "./_lib/log.js";

/**
 * Account quota for the CLI packages. A codebase scan consumes one
 * advanced-scan from the signed-in account's weekly allowance, so the
 * limit is enforced server-side instead of in the client.
 *
 *   GET  /api/quota?action=status   -> signed-in user + plan + weekly limit
 *   POST /api/quota?action=consume  { kind: "codebase", tier } -> consumes one
 */
async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST" && rejectCrossOrigin(req, res)) return;

  const url = new URL(req.url, "http://localhost");
  const action = url.searchParams.get("action") || (req.method === "GET" ? "status" : "consume");

  const user = await sessionUser(req);
  if (!user) return res.status(401).json({ error: "Sign in first.", code: "UNAUTHENTICATED" });

  const planId = (await getPlan(user.email)) || "free";
  const limit = deepLimitFor(planId);
  const currentUsed = await getDeepUsage(`codebase:${user.email}`);

  if (action === "status") {
    return res.status(200).json({
      ok: true,
      user: { email: user.email, name: user.name || null, plan: planId },
      limit,
      used: currentUsed,
    });
  }

  if (action !== "consume") {
    return res.status(400).json({ error: "Unknown action.", code: "UNKNOWN_ACTION" });
  }

  let raw = {};
  try {
    raw = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  } catch {
    return res.status(400).json({ error: "Malformed request." });
  }
  const kind = typeof raw.kind === "string" ? raw.kind.trim().toLowerCase() : "";
  if (kind !== "codebase") {
    return res.status(400).json({ error: "Unsupported quota kind.", code: "BAD_KIND" });
  }

  const used = await takeDeepQuota(`codebase:${user.email}`, limit);
  if (used.blocked) {
    return res.status(429).json({
      ok: false,
      error: `Advanced scan limit reached (${limit} per week on ${planId}). Upgrade your plan or try again in ${used.retryMins} minute${used.retryMins > 1 ? "s" : ""}.`,
      code: "DEEP_QUOTA",
      plan: planId,
      limit,
      used: used.count,
      retryMins: used.retryMins,
    });
  }

  return res.status(200).json({
    ok: true,
    plan: planId,
    limit,
    used: used.count,
    retryMins: 0,
  });
}

export default instrument("quota", handler);
