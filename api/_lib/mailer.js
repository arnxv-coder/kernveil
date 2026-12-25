/* ============================================================
   kernscan — mail transport

   Two providers, one interface. Brevo is preferred because its free tier
   only requires a verified *sender address*, so it can deliver to any
   recipient. Resend requires a verified domain, which means in test mode
   it can only reach the account's own address.

   Configuration (Vercel environment variables):
     BREVO_API_KEY   - enables delivery to any recipient
     BREVO_FROM      - verified sender, e.g. "kernscan <scan@example.com>"
     RESEND_API_KEY  - fallback; account-address-only in test mode
     LEADS_EMAIL     - where owner alerts go

   Every send reports { sent, provider, reason } so callers can log what
   actually happened rather than assuming.
   ============================================================ */

/** Stable 6-digit generator is in verifyToken.js (crypto-backed) - not here. */

import { withBreaker, noteFailure } from "./breaker.js";

async function sendViaBrevo({ to, subject, html, text }) {
  const key = process.env.BREVO_API_KEY;
  if (!key) return { sent: false, provider: "brevo", reason: "BREVO_API_KEY not configured" };

  const payload = {
    to: [{ email: to }],
    subject,
  };
  if (html) payload.htmlContent = html;
  if (text) payload.textContent = text;
  if (process.env.BREVO_FROM) {
    const m = process.env.BREVO_FROM.match(/^(.*)<([^>]+)>$/);
    payload.sender = m ? { name: m[1].trim(), email: m[2].trim() } : { name: "kernscan", email: process.env.BREVO_FROM };
  }

  // Circuit breaker: after repeated Brevo outages, fail fast for a cooldown
  // instead of making every sign-in wait on a dead provider.
  const res = await withBreaker(
    "mail:brevo",
    () =>
      fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
      }),
    null,
  );

  if (!res) return { sent: false, provider: "brevo", reason: "brevo temporarily unavailable (circuit open)" };
  if (res.status >= 500) noteFailure("mail:brevo");

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    return { sent: false, provider: "brevo", reason: `brevo ${res.status}: ${detail.slice(0, 240)}` };
  }
  return { sent: true, provider: "brevo" };
}

async function sendViaResend({ to, subject, html, text }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { sent: false, provider: "resend", reason: "RESEND_API_KEY not configured" };

  const body = {
    from: process.env.LEADS_FROM || "kernscan <onboarding@resend.dev>",
    to: [to],
    subject,
  };
  if (html) body.html = html;
  if (text) body.text = text;

  const res = await withBreaker(
    "mail:resend",
    () =>
      fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      }),
    null,
  );

  if (!res) return { sent: false, provider: "resend", reason: "resend temporarily unavailable (circuit open)" };
  if (res.status >= 500) noteFailure("mail:resend");

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    return { sent: false, provider: "resend", reason: `resend ${res.status}: ${detail.slice(0, 240)}` };
  }
  return { sent: true, provider: "resend" };
}

/**
 * Send one message, preferring any provider that can reach the recipient.
 * Order matters: Brevo first because it works without a domain.
 */
export async function send(message) {
  if (process.env.BREVO_API_KEY) {
    const viaBrevo = await sendViaBrevo(message).catch((e) => ({
      sent: false, provider: "brevo",
      reason: String(e && e.message ? e.message : e).slice(0, 240),
    }));
    if (viaBrevo.sent) return viaBrevo;
    // Fall through to Resend only if Resend could plausibly deliver.
    if (!process.env.RESEND_API_KEY) return viaBrevo;
    const viaResend = await sendViaResend(message).catch(() => ({
      sent: false, provider: "resend", reason: "unavailable",
    }));
    if (viaResend.sent) return viaResend;
    return viaBrevo;
  }

  if (process.env.RESEND_API_KEY) return sendViaResend(message).catch((e) => ({
    sent: false, provider: "resend",
    reason: String(e && e.message ? e.message : e).slice(0, 240),
  }));

  return { sent: false, provider: "none", reason: "no email provider configured" };
}

/**
 * True when some provider is configured, so a code can at least be attempted.
 * Brevo can reach any recipient; Resend in test mode can only reach the
 * account address, but refusing outright would block that case too - the
 * send itself reports the honest reason when it fails.
 */
export function canReachVisitors() {
  return Boolean(process.env.BREVO_API_KEY || process.env.RESEND_API_KEY);
}

/** Which providers are configured. Booleans only - never expose the keys. */
export function providerStatus() {
  return {
    brevo: Boolean(process.env.BREVO_API_KEY),
    resend: Boolean(process.env.RESEND_API_KEY),
    leadsEmail: Boolean(process.env.LEADS_EMAIL),
  };
}

/**
 * Ask Brevo what it thinks of the configured key and sender, so a failed
 * send can be told apart from a mistyped sender without opening the
 * dashboard. Booleans only - never the key, never the address - so
 * /api/health can stay public. null means "could not determine".
 */
export async function brevoDiagnostics() {
  const key = process.env.BREVO_API_KEY;
  if (!key) return { keyValid: null, senderConfigured: false, senderVerified: null };

  const from = (process.env.BREVO_FROM || "").trim();
  const m = from.match(/^(.*)<([^>]+)>$/);
  const sender = (m ? m[2] : from).trim().toLowerCase();

  try {
    const res = await fetch("https://api.brevo.com/v3/senders", {
      headers: { "api-key": key, Accept: "application/json" },
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) {
      return { keyValid: false, senderConfigured: Boolean(sender), senderVerified: null };
    }
    const data = await res.json().catch(() => ({}));
    const senders = Array.isArray(data.senders)
      ? data.senders.map((s) => String(s.email || "").trim().toLowerCase())
      : [];
    return {
      keyValid: true,
      senderConfigured: Boolean(sender),
      senderVerified: sender ? senders.includes(sender) : false,
    };
  } catch {
    return { keyValid: null, senderConfigured: Boolean(sender), senderVerified: null };
  }
}