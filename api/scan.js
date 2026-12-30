import { rejectCrossOrigin } from "./_lib/originGuard.js";

/* ============================================================
   kernscan — /api/scan
   Public domain scanner.

   POST { host }                     -> redacted preview (score + issue count)
   POST { host, depth: "premium" } -> CORS, cookie and CSP review, plus extra paths
   POST { host, depth: "deep" }     -> Premium plus scoped discovery checks
                                        (both advanced depths share the weekly allowance)
   POST { host, email, code }        -> verified; report emailed to the visitor
                                        and the lead is emailed to the owner

   A full report requires a one-time code that was emailed to the address,
   which proves the visitor controls it. Codes live in /api/verify.

   Email delivery is best-effort. If the visitor's message cannot be sent,
   the full report is returned in the response instead so the scan page
   can fall back to showing it rather than dead-ending.

   Rate limiting is in-memory and therefore best-effort: it protects a
   warm function instance but resets on cold start and is not shared
   across concurrent instances. Limits: scans per network, full reports
   per email address, and concurrent scans per instance. For a hard
   guarantee put a platform limiter (e.g. a Vercel Firewall rate limit
   rule) in front of this endpoint. Limits can be tuned with
   SCAN_RATE_MAX, SCAN_EMAIL_RATE_MAX and SCAN_MAX_IN_FLIGHT.
   ============================================================ */

import { scanHost, toPreview, normalizeHost } from "./_lib/scanCore.js";
import { verifyOwnership } from "./_lib/ownership.js";
import { buildReportHtml, buildReportText, buildReportSubject } from "./_lib/reportEmail.js";
import { validateEmail } from "./_lib/emailGuard.js";
import { send } from "./_lib/mailer.js";
import { checkToken, tokenFromCookie, cookieHeader } from "./_lib/verifyToken.js";
import { hasDb } from "./_lib/db.js";
import { getPlan, hitLimit, saveLead, saveScan } from "./_lib/store.js";
import { saveFindings } from "./_lib/findings.js";
import { maskEmail } from "./_lib/logSafe.js";
import { PLANS, deepLimitFor, planFor } from "./_lib/plans.js";
import { takeDeepQuota } from "./_lib/deepQuota.js";
import { cacheGet, cacheSet } from "./_lib/cache.js";
import { enqueueJob, scheduleDrain } from "./_lib/jobs.js";
import { JOB_HANDLERS, buildLeadAlert } from "./_lib/leadJobs.js";
import { instrument, logEvent } from "./_lib/log.js";

const PREVIEW_CACHE_TTL_SECONDS = 120;
const INLINE_ALERT_TIMEOUT_MS = 6000;

/** Cache key for a public, unverified standard preview (never full reports). */
function standardPreviewKey(host) {
  try {
    const norm = normalizeHost(host);
    return norm ? `scan:v1:preview:${norm}` : "";
  } catch {
    return "";
  }
}

const WINDOW_MS = 60 * 60 * 1000;
// The verification cookie lives as long as the code it carries.
const TOKEN_TTL_SECONDS = 10 * 60;
// Generous enough that people sharing an office, campus or carrier NAT are not
// locked out by colleagues' scans, while still capping automated abuse.
const MAX_PER_WINDOW = Number(process.env.SCAN_RATE_MAX) || 30;
// A verified address can request full reports; cap those separately so one
// address cannot fill an inbox or burn the mail quota.
const MAX_EMAILS_PER_WINDOW = Number(process.env.SCAN_EMAIL_RATE_MAX) || 6;
// A single instance runs at most this many scans at once, so a burst cannot
// exhaust its memory or stack every outbound request.
const MAX_IN_FLIGHT = Number(process.env.SCAN_MAX_IN_FLIGHT) || 4;
const BUCKETS = new Map();
let inFlight = 0;

function clientKey(req) {
  // x-real-ip is set by the platform edge; the left-most x-forwarded-for
  // entry is client-controlled, so only fall back to the right-most one.
  const real = req.headers["x-real-ip"];
  if (typeof real === "string" && real.length) return real;
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length) return fwd.split(",").pop().trim();
  return "unknown";
}

function rateLimited(key, max = MAX_PER_WINDOW) {
  const now = Date.now();
  const bucket = BUCKETS.get(key);
  if (!bucket || now - bucket.start > WINDOW_MS) {
    BUCKETS.set(key, { start: now, count: 1 });
    // Opportunistic cleanup so the map cannot grow without bound.
    if (BUCKETS.size > 5000) {
      for (const [k, v] of BUCKETS) if (now - v.start > WINDOW_MS) BUCKETS.delete(k);
    }
    return false;
  }
  bucket.count += 1;
  return bucket.count > max;
}

/**
 * Rate limit across instances when the database is available, with the
 * in-memory limiter as the fallback so a cold start or a DB outage never
 * disables the protection entirely.
 */
async function overLimit(key, max = MAX_PER_WINDOW) {
  if (hasDb()) {
    try {
      const result = await hitLimit(key, max, WINDOW_MS);
      return result.blocked;
    } catch (e) {
      console.warn(`[scan] shared rate limit unavailable: ${String(e && e.message ? e.message : e).slice(0, 160)}`);
    }
  }
  return rateLimited(key, max);
}

/** Sends the visitor their report. This is the thing the lead is buying. */
async function deliverReport({ email, report }) {
  return send({
    to: email,
    subject: buildReportSubject(report),
    html: buildReportHtml(report),
    text: buildReportText(report),
  });
}

/** Tells the owner a lead came in. Must never block the visitor's report. */
async function notifyLead({ host, email, result, delivery, ref }) {
  const to = process.env.LEADS_EMAIL;
  if (!to) return { sent: false, reason: "LEADS_EMAIL not configured" };

  const issues = result.checks
    .filter((c) => c.status === "fail" || c.status === "warn")
    .map((c) => `  ${c.title} - ${c.status.toUpperCase()}: ${c.summary}`)
    .join("\n");

  return send({
    to,
    subject: `Scan lead: ${host} (grade ${result.grade}, ${result.totals.fail} failing)`,
    text: [
      `New scan lead`,
      ``,
      `Domain: ${host}`,
      `Their email: ${email}`,
      `Source: ${ref || "direct"}`,
      `Email verified by code: yes`,
      `Score: ${result.score}/100 (${result.grade})`,
      `Findings: ${result.totals.fail} fail, ${result.totals.warn} warn, ${result.totals.pass} pass`,
      `Report emailed to them: ${delivery && delivery.sent ? "yes" : "NO - " + (delivery && delivery.reason)}`,
      ``,
      `Issues:`,
      issues || "  (none)",
    ].join("\n"),
  });
}

/**
 * Verifies the submitted code against the signed token in the HttpOnly
 * cookie set by /api/verify. The token is self-contained, so this works
 * no matter which serverless instance handles the request.
 *
 * A wrong code consumes one attempt: the re-signed token that carries the
 * attempt counter must go back to the browser, otherwise every attempt
 * would start from zero and the limit would never be enforced.
 */
function verifySubmittedCode(req, res, email, submitted) {
  const token = tokenFromCookie(req.headers && req.headers.cookie);
  const result = checkToken(token, email, submitted);
  if (!result.ok && result.token) {
    res.setHeader("Set-Cookie", cookieHeader(result.token, TOKEN_TTL_SECONDS));
  }
  return result;
}

async function handler(req, res) {
  if (req.method === "POST" && rejectCrossOrigin(req, res)) return;
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Use POST." });
  }

  let host;
  let email;
  let code;
  let ref = "";
  let depth = "standard";
  let ownershipToken = "";
  try {
    const raw = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    // Honeypot: this field is hidden from people, so anything in it is a bot.
    if (typeof raw.website === "string" && raw.website.trim()) {
      return res.status(400).json({ error: "Malformed request." });
    }
    host = raw.host;
    depth = raw.depth === "deep" ? "deep" : raw.depth === "premium" ? "premium" : "standard";
    email = typeof raw.email === "string" ? raw.email.trim().toLowerCase() : "";
    code = typeof raw.code === "string" ? raw.code.trim() : "";
    ownershipToken = typeof raw.ownershipToken === "string" ? raw.ownershipToken.trim() : "";
    // Campaign source from the bio link (?ref=ig). Cosmetic, so sanitize
    // rather than reject: it only ever appears in the owner's lead email.
    ref = typeof raw.ref === "string" ? raw.ref.trim().toLowerCase().slice(0, 32).replace(/[^a-z0-9_-]/g, "") : "";
  } catch {
    return res.status(400).json({ error: "Malformed request." });
  }

  // Advanced scans add network probes, so use tighter per-IP limits.
  const ipMax = depth === "deep"
    ? Math.max(4, Math.floor(MAX_PER_WINDOW / 3))
    : depth === "premium"
      ? Math.max(4, Math.floor(MAX_PER_WINDOW / 2))
      : MAX_PER_WINDOW;
  if (await overLimit(`scan:ip:${clientKey(req)}`, ipMax)) {
    return res.status(429).json({
      error: "Too many scans from this network. Try again later, or email us and we will run it for you.",
    });
  }

  // An address alone is not proof of anything. Without a correct code we
  // only ever return the preview, so nobody can unlock a report - or plant a
  // junk lead - just by typing an email.
  let verifiedEmail = null;
  if (email) {
    const check = validateEmail(email);
    if (!check.ok) return res.status(400).json({ error: check.error, field: "email" });
    const verified = verifySubmittedCode(req, res, check.email, code);
    if (!verified.ok) {
      return res.status(401).json({ error: verified.error, field: "code", needsCode: true });
    }
    verifiedEmail = check.email;
  }

  if (verifiedEmail && (await overLimit(`scan:email:${verifiedEmail}`, MAX_EMAILS_PER_WINDOW))) {
    return res.status(429).json({
      error: "Too many reports requested for this email address. Try again later.",
    });
  }

  // Premium and Deep scans share the existing weekly advanced-scan allowance.
  // The identity is the verified email when there is one, otherwise the
  // network. With no database everyone is on the free plan.
  let quota = null;
  if (depth === "premium" || depth === "deep") {
    const identity = verifiedEmail ? `email:${verifiedEmail}` : `ip:${clientKey(req)}`;
    let planId = "free";
    if (verifiedEmail && hasDb()) {
      try {
        planId = planFor(await getPlan(verifiedEmail));
      } catch (e) {
        console.warn(`[scan] plan lookup failed: ${String(e && e.message ? e.message : e).slice(0, 160)}`);
      }
    }
    const limit = deepLimitFor(planId);
    const used = await takeDeepQuota(`deep:${identity}`, limit);
    quota = {
      plan: planId,
      planName: PLANS[planId].name,
      limit,
      used: used.count,
      remaining: Math.max(0, limit - used.count),
      resetsInMins: used.retryMins,
    };
    if (used.blocked) {
      return res.status(429).json({
        error: `Advanced scan limit reached (${limit} per week on ${PLANS[planId].name}). Upgrade your plan or try again in ${used.retryMins} minutes.`,
        code: "DEEP_QUOTA",
        quota,
      });
    }
  }

  if (inFlight >= MAX_IN_FLIGHT) {
    res.setHeader("Retry-After", "10");
    return res.status(503).json({ error: "The scanner is busy right now. Try again in a moment." });
  }

  inFlight += 1;
  try {
    // Repeat standard previews for the same host are served from the cache
    // (Upstash Redis when configured, per-instance memory otherwise).
    const previewCacheKey = !verifiedEmail && depth === "standard" ? standardPreviewKey(host) : "";
    if (previewCacheKey) {
      const cached = await cacheGet(previewCacheKey);
      if (cached && cached.preview) {
        return res.status(200).json({
          preview: cached.preview,
          report: null,
          gated: true,
          cached: true,
          ...(quota ? { quota } : {}),
        });
      }
    }

    // Active scanning of a domain requires proof of ownership: the visitor
    // must publish _kernscan-verify.<host> as a DNS TXT record containing the
    // token issued by /api/ownership. Without it we only return the preview.
    const wantsFull = Boolean(verifiedEmail);
    let ownershipOk = false;
    if (verifiedEmail && ownershipToken) {
      try {
        const checked = await verifyOwnership(host, ownershipToken);
        ownershipOk = Boolean(checked.verified);
        if (!ownershipOk) {
          logEvent("info", "ownership_rejected", { host, reason: checked.reason });
        }
      } catch (e) {
        console.warn(`[scan] ownership check failed: ${String(e && e.message ? e.message : e).slice(0, 160)}`);
      }
    }

    if (wantsFull && !ownershipOk) {
      return res.status(401).json({
        error: "Prove you own this domain before a full scan.",
        field: "ownershipToken",
        needsOwnership: true,
        txtName: `_kernscan-verify.${host}`,
      });
    }

    const result = await scanHost(host, { depth });

    if (!result.dnsOk) {
      return res.status(200).json({
        preview: toPreview(result),
        report: null,
        message: "That domain has no public DNS records, so there is nothing to scan.",
        ...(quota ? { quota } : {}),
      });
    }

    if (!wantsFull) {
      const preview = toPreview(result);
      if (previewCacheKey) await cacheSet(previewCacheKey, { preview }, PREVIEW_CACHE_TTL_SECONDS);
      return res.status(200).json({
        preview,
        report: null,
        gated: true,
        ...(quota ? { quota } : {}),
      });
    }

    // Findings are derived from fail/warn checks and stored separately
    // from the check-level payload so a full report can surface them.
    const findings = (result.checks || [])
      .filter((c) => c.status === "fail" || c.status === "warn")
      .map((c) => ({
        rule: c.rule,
        summary: c.summary,
        evidence: c.evidence || [],
        weight: c.weight || 0,
        fix: c.fix || null,
      }));

    const report = {
      host: result.host,
      depth: result.depth,
      scannedAt: result.scannedAt,
      score: result.score,
      grade: result.grade,
      totals: result.totals,
      checks: result.checks,
      coverage: result.coverage,
      complete: result.complete,
      findings,
    };

    // The report email and the database writes do not depend on each other,
    // so they run at the same time instead of one after the other.
    const deliveryPromise = deliverReport({ email: verifiedEmail, report }).catch((e) => ({
      sent: false,
      reason: String(e && e.message ? e.message : e).slice(0, 240),
    }));

    // Best-effort memory: a database outage must never cost the visitor
    // their report, and a failed save must never be silent.
    let scanId = null;
    try {
      scanId = await saveScan({
        host: result.host,
        score: result.score,
        grade: result.grade,
        totals: result.totals,
        checks: result.checks,
      });
    } catch (e) {
      console.warn(`[scan] could not save scan: ${String(e && e.message ? e.message : e).slice(0, 160)}`);
    }
    try {
      await saveLead({ email: verifiedEmail, host: result.host, scanId, ref });
    } catch (e) {
      console.warn(`[scan] could not save lead: ${String(e && e.message ? e.message : e).slice(0, 160)}`);
    }
    try {
      await saveFindings({ scanId, host: result.host, checks: result.checks || [] });
    } catch (e) {
      console.warn(`[scan] could not save findings: ${String(e && e.message ? e.message : e).slice(0, 160)}`);
    }

    // The report goes to their inbox. If that fails we fall back to
    // returning it so the page can show it, rather than dead-ending the
    // visitor on a send failure they cannot act on.
    const delivery = await deliveryPromise;

    if (!delivery.sent) {
      console.warn(`[scan] report email to ${maskEmail(verifiedEmail)} failed: ${delivery.reason}`);
    }

    // Owner alerts and failed report emails go through the durable job queue
    // when a database is attached (enqueue only, drained after the response),
    // with the original inline paths as the no-database / test fallback.
    let notify = { sent: false, reason: "not queued" };
    let leadQueued = false;
    let reportRetryQueued = false;
    const leadPayload = buildLeadAlert({
      host: result.host,
      email: verifiedEmail,
      score: result.score,
      grade: result.grade,
      totals: result.totals,
      issues: result.checks
        .filter((c) => c.status === "fail" || c.status === "warn")
        .map((c) => `  ${c.title} - ${c.status.toUpperCase()}: ${c.summary}`)
        .join("\n"),
      delivery,
      ref,
    });
    if (leadPayload.to) {
      const leadJobId = await enqueueJob("lead.notify", leadPayload);
      leadQueued = Boolean(leadJobId);
    }
    if (!delivery.sent) {
      const retryJobId = await enqueueJob("report.email", {
        to: verifiedEmail,
        subject: buildReportSubject(report),
        html: buildReportHtml(report),
        text: buildReportText(report),
      });
      reportRetryQueued = Boolean(retryJobId);
    }
    if (leadQueued || reportRetryQueued) {
      const kinds = [];
      if (leadQueued) kinds.push("lead.notify");
      if (reportRetryQueued) kinds.push("report.email");
      scheduleDrain(JOB_HANDLERS, { limit: 3, kinds });
    }

    if (!leadQueued && leadPayload.to) {
      // Inline fallback (no database): still tell the owner, bounded by a
      // timeout so a slow mail provider cannot hold the visitor's response.
      let alertTimer = null;
      const alertTimeout = new Promise((resolve) => {
        alertTimer = setTimeout(
          () => resolve({ sent: false, reason: "lead alert timed out" }),
          INLINE_ALERT_TIMEOUT_MS,
        );
        if (alertTimer && typeof alertTimer.unref === "function") alertTimer.unref();
      });
      notify = await Promise.race([
        notifyLead({ host: result.host, email: verifiedEmail, result, delivery, ref }),
        alertTimeout,
      ])
        .catch((e) => ({
          sent: false,
          reason: String(e && e.message ? e.message : e).slice(0, 200),
        }))
        .finally(() => clearTimeout(alertTimer));
    }

    if (!notify.sent && !leadQueued) {
      const quietSkip = !leadPayload.to;
      if (!quietSkip) {
        console.warn(
          `[scan] lead captured but not emailed (${notify.reason}). ` +
            `Set an email provider and LEADS_EMAIL to receive lead alerts.`,
        );
      }
    }
    if (leadQueued || reportRetryQueued) {
      logEvent("info", "scan_jobs_queued", {
        host: result.host,
        lead: leadQueued,
        report_retry: reportRetryQueued,
      });
    }

    return res.status(200).json({
      preview: toPreview(result),
      report: delivery.sent ? null : report,
      gated: false,
      verified: true,
      emailed: delivery.sent,
      emailedTo: delivery.sent ? verifiedEmail : null,
      leadCaptured: true,
      notified: leadQueued || notify.sent,
      notifiedQueued: leadQueued,
      reportRetryQueued,
      saved: Boolean(scanId),
      ...(quota ? { quota } : {}),
    });
  } catch (err) {
    const message = String(err && err.message ? err.message : err).slice(0, 200);
    // Only messages we deliberately wrote for visitors are echoed back; any
    // other failure is logged here and answered with a generic error.
    const userFacing = [
      /^Enter a domain to scan\.$/,
      /^That does not look like a domain\./,
      /^That domain cannot be resolved publicly\.$/,
      /^That domain resolves to a private address and cannot be scanned\.$/,
    ].some((re) => re.test(message));
    if (!userFacing) console.warn(`[scan] failed: ${message}`);
    return res.status(userFacing ? 400 : 500).json({
      error: userFacing ? message : "Something went wrong on our side. Please try again.",
    });
  } finally {
    inFlight -= 1;
  }
}

export default instrument("scan", handler);
