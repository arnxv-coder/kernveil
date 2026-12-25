/* ============================================================
   kernscan - background job handlers

   Kept in one place so both /api/scan (post-response drain) and the
   /api/jobs cron process the same queue with the same handlers.
   ============================================================ */

import { send } from "./mailer.js";
import { maskEmail } from "./logSafe.js";

/** Build the owner alert message for a captured lead. */
export function buildLeadAlert({ host, email, score, grade, totals, issues, delivery, ref, source }) {
  return {
    to: process.env.LEADS_EMAIL || "",
    subject: `Scan lead: ${host} (grade ${grade}, ${totals && totals.fail ? totals.fail : 0} failing)`,
    text: [
      `New scan lead`,
      ``,
      `Domain: ${host}`,
      `Their email: ${email}`,
      `Source: ${ref || source || "direct"}`,
      `Email verified by code: yes`,
      `Score: ${score}/100 (${grade})`,
      `Findings: ${totals ? totals.fail : 0} fail, ${totals ? totals.warn : 0} warn, ${totals ? totals.pass : 0} pass`,
      `Report emailed to them: ${delivery && delivery.sent ? "yes" : "NO - " + (delivery && delivery.reason)}`,
      ``,
      `Issues:`,
      issues || "  (none)",
    ].join("\n"),
  };
}

async function runLeadNotify(payload) {
  const to = payload && payload.to ? String(payload.to) : "";
  if (!to) return; // No owner inbox configured: nothing to deliver.
  const result = await send({
    to,
    subject: String(payload.subject || "Scan lead"),
    text: String(payload.text || ""),
  });
  if (!result.sent) {
    throw new Error(`lead alert not sent: ${result.reason || "unknown"}`);
  }
}

async function runReportEmail(payload) {
  const to = payload && payload.to ? String(payload.to) : "";
  if (!to) return;
  const result = await send({
    to,
    subject: String(payload.subject || "Your kernscan report"),
    html: payload.html ? String(payload.html) : undefined,
    text: payload.text ? String(payload.text) : undefined,
  });
  if (!result.sent) {
    throw new Error(`report email to ${maskEmail(to)} not sent: ${result.reason || "unknown"}`);
  }
}

export const JOB_HANDLERS = {
  "lead.notify": runLeadNotify,
  "report.email": runReportEmail,
};
