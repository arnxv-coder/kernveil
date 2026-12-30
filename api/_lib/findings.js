/* ============================================================
   kernscan - finding model and verification store.

   Findings turn scan checks into stable, evidence-backed records
   that can be tracked across scans:

     open -> fixed pending verification -> verified fixed
                                           (reopen on reappearance)

   Every write is best-effort: a database outage never breaks a scan.
   ============================================================ */

import { hasDb, query } from "./db.js";
import { ensureStoreSchema } from "./schema.js";

const LIFECYCLE_OPEN = "open";
const LIFECYCLE_FIXED_PENDING = "fixed_pending_verification";
const LIFECYCLE_VERIFIED_FIXED = "verified_fixed";
const LIFECYCLE_REOPENED = "reopened";
const LIFECYCLE_DISMISSED = "dismissed";

const RESULT_REMAINS = "remains";
const RESULT_RESOLVED = "resolved";
const RESULT_INCONCLUSIVE = "inconclusive";

/** Severity derived from check weight + status. */
function severityFrom(weight, status) {
  if (status === "fail") {
    if (weight >= 12) return "high";
    if (weight >= 6) return "medium";
    return "low";
  }
  if (status === "warn") {
    if (weight >= 8) return "medium";
    return "low";
  }
  return "info";
}

/** Confidence derived from the detection method used. */
function confidenceFrom(method) {
  switch (method) {
    case "live-tls-inspection":
    case "http-probe":
      return "high";
    case "http-response-inspection":
    case "dns-query":
      return "medium";
    case "dns-enumeration":
      return "low";
    default:
      return "medium";
  }
}

/** CWE reference per rule when one applies (null = none defined). */
const CWE_BY_RULE = {
  "tls-certificate": "CWE-295",
  "https-enforced": "CWE-319",
  "security-headers": "CWE-693",
  "dmarc": "CWE-352",
  "spf": "CWE-352",
  "dkim": "CWE-352",
  "mx": "CWE-352",
  "cors-policy": "CWE-942",
  "cookie-security": "CWE-614",
  "exposed-files": "CWE-538",
  "http-methods": "CWE-...",
  "redirect-chain": "CWE-...",
  "subdomains": "CWE-...",
};

/** Detection method per rule. */
const DETECTION_METHOD_BY_RULE = {
  "tls-certificate": "live-tls-inspection",
  "https-enforced": "http-probe",
  "redirect-chain": "http-probe",
  "http-methods": "http-probe",
  "security-headers": "http-response-inspection",
  "cors-policy": "http-response-inspection",
  "cookie-security": "http-response-inspection",
  "csp-quality": "http-response-inspection",
  "exposed-files": "http-response-inspection",
  "security-txt": "http-response-inspection",
  "spf": "dns-query",
  "dkim": "dns-query",
  "dmarc": "dns-query",
  "dnssec": "dns-query",
  "caa": "dns-query",
  "mx": "dns-query",
  "subdomains": "dns-enumeration",
};

/** Short "why it matters" line per severity + rule family. */
function whyItMatters(rule, severity) {
  const byRule = {
    "tls-certificate": "An expired or invalid certificate lets attackers impersonate the site and intercept traffic.",
    "https-enforced": "Cleartext traffic can be read or modified by anyone on the network path.",
    "security-headers": "Missing browser protections raise the impact of injection and clickjacking bugs.",
    "dmarc": "Without DMARC, attackers can spoof the domain's email and phish its users.",
    "spf": "Without SPF, receivers cannot tell whether mail claiming this domain is authorised.",
    "dkim": "Without DKIM, receivers cannot cryptographically verify that mail came from this domain.",
    "mx": "Unresolvable MX hosts silently lose mail and can be claimed by an attacker.",
    "cors-policy": "Overly permissive CORS can expose user data to cross-origin attackers.",
    "cookie-security": "Unprotected session cookies can be stolen or sent cross-site.",
    "exposed-files": "Publicly reachable config or secret files can leak credentials.",
  };
  const base = byRule[rule] || "The check did not pass, so the domain does not meet this control.";
  return severity === "high"
    ? `This is a high-severity gap. ${base}`
    : severity === "medium"
      ? `This is a medium-severity gap. ${base}`
      : `This is a low-severity gap. ${base}`;
}

/**
 * Map a single scan check to a finding draft.
 * Only fail/warn checks become findings; pass/unknown are informational.
 */
function findingFromCheck(host, check) {
  const method = DETECTION_METHOD_BY_RULE[check.rule] || "http-probe";
  const severity = severityFrom(check.weight || 0, check.status);
  return {
    rule: check.rule,
    asset: host,
    location: "/",
    severity,
    confidence: confidenceFrom(method),
    evidence: check.evidence || [],
    detection_method: method,
    summary: check.summary || "",
    why_it_matters: whyItMatters(check.rule, severity),
    remediation: check.fix || null,
    cwe: CWE_BY_RULE[check.rule] || null,
    cve: null,
  };
}

/**
 * Insert or dedupe findings for a scan. Only fail/warn checks are stored.
 *
 * - A new finding is created with lifecycle `open`.
 * - An existing finding for the same asset + rule is updated: last_detected,
 *   evidence, severity, confidence, summary and remediation are refreshed.
 * - A finding that was `verified_fixed` but reappears is reopened to `open`.
 * - A `dismissed` finding is never reopened automatically.
 *
 * @returns {Array<{id: string, rule: string, state: string, isNew: boolean}>}
 */
export async function saveFindings({ scanId, host, checks }) {
  if (!hasDb()) return [];
  await ensureStoreSchema();
  const saved = [];

  for (const check of checks || []) {
    if (check.status === "pass" || check.status === "unknown") continue;

    const draft = findingFromCheck(host, check);

    const existing = await query(
      `select id, lifecycle_state from findings
       where asset = $1 and rule = $2
       order by last_detected desc
       limit 1`,
      [draft.asset, draft.rule]
    );

    const row = existing[0];
    if (row) {
      const prevState = row.lifecycle_state;
      let nextState = prevState;
      if (prevState === LIFECYCLE_VERIFIED_FIXED) {
        // The issue genuinely reappeared: reopen it.
        nextState = LIFECYCLE_REOPENED;
      } else if (prevState === LIFECYCLE_DISMISSED) {
        // Respect an explicit dismissal: never auto-reopen.
        nextState = LIFECYCLE_DISMISSED;
      }

      await query(
        `update findings
         set scan_id = $1, last_detected = now(), updated_at = now(),
             severity = $2, confidence = $3, evidence = $4::jsonb,
             detection_method = $5, summary = $6,
             why_it_matters = $7, remediation = $8, cwe = $9, cve = $10,
             lifecycle_state = $11
         where id = $12`,
        [
          scanId,
          draft.severity,
          draft.confidence,
          JSON.stringify(draft.evidence),
          draft.detection_method,
          draft.summary,
          draft.why_it_matters,
          draft.remediation,
          draft.cwe,
          draft.cve,
          nextState,
          row.id,
        ]
      );
      saved.push({ id: row.id, rule: draft.rule, state: nextState, isNew: false });
    } else {
      const rows = await query(
        `insert into findings
         (scan_id, asset, rule, location, severity, confidence, evidence,
          detection_method, summary, why_it_matters, remediation, cwe, cve,
          lifecycle_state, first_detected, last_detected)
         values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,$13,
                 $14, now(), now())
         returning id`,
        [
          scanId,
          draft.asset,
          draft.rule,
          draft.location,
          draft.severity,
          draft.confidence,
          JSON.stringify(draft.evidence),
          draft.detection_method,
          draft.summary,
          draft.why_it_matters,
          draft.remediation,
          draft.cwe,
          draft.cve,
          LIFECYCLE_OPEN,
        ]
      );
      saved.push({
        id: rows[0] ? rows[0].id : null,
        rule: draft.rule,
        state: LIFECYCLE_OPEN,
        isNew: true,
      });
    }
  }

  return saved;
}

/** List findings, optionally filtered by asset and/or lifecycle state. */
export async function listFindings({ asset, state, limit = 50, offset = 0 } = {}) {
  if (!hasDb()) return [];
  await ensureStoreSchema();
  let sql = `select id, scan_id, asset, rule, location, severity, confidence,
                    evidence, detection_method, summary, why_it_matters,
                    remediation, cwe, cve, lifecycle_state,
                    first_detected, last_detected, created_at, updated_at
             from findings`;
  const params = [];
  const clauses = [];
  if (asset) {
    clauses.push(`asset = $${params.length + 1}`);
    params.push(asset);
  }
  if (state) {
    clauses.push(`lifecycle_state = $${params.length + 1}`);
    params.push(state);
  }
  if (clauses.length) sql += ` where ` + clauses.join(" and ");
  sql += ` order by last_detected desc limit $${params.length + 1} offset $${params.length + 2}`;
  params.push(limit, offset);
  return readQuery(sql, params);
}

/** Get a single finding by id. */
export async function getFinding(id) {
  if (!hasDb()) return null;
  await ensureStoreSchema();
  const rows = await readQuery(
    `select id, scan_id, asset, rule, location, severity, confidence,
            evidence, detection_method, summary, why_it_matters,
            remediation, cwe, cve, lifecycle_state,
            first_detected, last_detected, created_at, updated_at
     from findings where id = $1`,
    [id]
  );
  return rows[0] || null;
}

/** Change a finding's lifecycle state (open / fixed pending verification / verified fixed / reopened / dismissed). */
export async function updateFindingLifecycle(id, { state, _note = null } = {}) {
  if (!hasDb()) return null;
  await ensureStoreSchema();
  const valid = new Set([
    LIFECYCLE_OPEN,
    LIFECYCLE_FIXED_PENDING,
    LIFECYCLE_VERIFIED_FIXED,
    LIFECYCLE_REOPENED,
    LIFECYCLE_DISMISSED,
  ]);
  if (!valid.has(state)) return null;
  const rows = await query(
    `update findings
     set lifecycle_state = $1, updated_at = now()
     where id = $2
     returning id, lifecycle_state, updated_at`,
    [state, id]
  );
  return rows[0] || null;
}

/**
 * Record a verification result for a finding and, when resolved, move the
 * finding to `verified_fixed`.
 *
 * @returns {{id: string|null, findingId: string|null, result: string|null}}
 */
export async function recordVerification({
  findingId,
  scanId,
  result,
  reason,
  evidenceBefore,
  evidenceAfter,
}) {
  if (!hasDb()) return { id: null, findingId: null, result: null };
  await ensureStoreSchema();
  const valid = new Set([RESULT_REMAINS, RESULT_RESOLVED, RESULT_INCONCLUSIVE]);
  if (!valid.has(result)) return { id: null, findingId: null, result: null };

  const rows = await query(
    `insert into finding_verifications
     (finding_id, scan_id, result, reason, evidence_before, evidence_after)
     values ($1,$2,$3,$4,$5::jsonb,$6::jsonb)
     returning id`,
    [
      findingId,
      scanId,
      result,
      reason || null,
      JSON.stringify(evidenceBefore || {}),
      JSON.stringify(evidenceAfter || {}),
    ]
  );
  const verificationId = rows[0] ? rows[0].id : null;

  if (result === RESULT_RESOLVED) {
    await query(
      `update findings set lifecycle_state = $1, updated_at = now() where id = $2`,
      [LIFECYCLE_VERIFIED_FIXED, findingId]
    );
  }

  return { id: verificationId, findingId, result };
}

async function readQuery(text, params = []) {
  const READ_ATTEMPTS = 3;
  const READ_BASE_DELAY_MS = 120;
  const TRANSIENT_READ =
    /timeout|timed out|ECONNRESET|ETIMEDOUT|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|fetch failed|socket|connection terminated|too many connections|temporarily unavailable|50[234]/i;
  let lastError;
  for (let attempt = 1; attempt <= READ_ATTEMPTS; attempt++) {
    try {
      return await query(text, params);
    } catch (err) {
      lastError = err;
      const message = String((err && err.message) || err || "");
      if (attempt === READ_ATTEMPTS || !TRANSIENT_READ.test(message)) throw err;
      await new Promise((r) => setTimeout(r, READ_BASE_DELAY_MS * 2 ** (attempt - 1)));
    }
  }
  throw lastError;
}
