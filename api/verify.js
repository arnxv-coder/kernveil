/* ============================================================
   kernscan — /api/verify
   Emails a one-time code and hands the browser a signed, expiring
   token in an HttpOnly cookie. Nothing is stored server-side, so this
   works regardless of which serverless instance handles the request.

   Still rate limited per IP and per address to stop it being used as a
   free mail cannon.
   ============================================================ */

import { validateEmail } from "./_lib/emailGuard.js";
import { send, canReachVisitors } from "./_lib/mailer.js";
import { issueToken, cookieHeader, newCode } from "./_lib/verifyToken.js";
import { hasDb } from "./_lib/db.js";
import { hitLimit } from "./_lib/store.js";
import { maskEmail } from "./_lib/logSafe.js";
import { rejectCrossOrigin } from "./_lib/originGuard.js";
import { instrument } from "./_lib/log.js";

const MAX_SENDS_PER_IP_HOUR = 5;
const MAX_SENDS_PER_ADDRESS_HOUR = 3;
const RESEND_AFTER_MS = 60 * 1000;
const TOKEN_TTL_SECONDS = 10 * 60;

const ipHits = new Map();   // ip -> timestamps
const addrHits = new Map(); // email -> timestamps

function prune() {
  const now = Date.now();
  for (const [k, list] of ipHits) {
    const kept = list.filter((t) => now - t < 3600_000);
    if (kept.length) ipHits.set(k, kept);
    else ipHits.delete(k);
  }
  for (const [k, list] of addrHits) {
    const kept = list.filter((t) => now - t < 3600_000);
    if (kept.length) addrHits.set(k, kept);
    else addrHits.delete(k);
  }
}

function hit(map, key, limit) {
  const now = Date.now();
  const list = (map.get(key) || []).filter((t) => now - t < 3600_000);
  if (list.length >= limit) {
    map.set(key, list);
    // Report when the oldest hit ages out so the message can be honest,
    // instead of telling someone to wait a minute for an hourly cap.
    const retryMins = Math.max(1, Math.ceil((list[0] + 3600_000 - now) / 60000));
    return { blocked: true, retryMins };
  }
  list.push(now);
  map.set(key, list);
  return { blocked: false };
}

/** Hourly limit shared across instances when a database is available. */
async function hourlyLimit(map, key, limit) {
  if (hasDb()) {
    try {
      return await hitLimit(key, limit, 3600_000);
    } catch (e) {
      console.warn(`[verify] shared rate limit unavailable: ${String(e && e.message ? e.message : e).slice(0, 160)}`);
    }
  }
  return hit(map, key, limit);
}

function clientIp(req) {
  // x-real-ip is set by the platform edge and cannot be spoofed by the client;
  // the left-most x-forwarded-for entry is client-controlled, so only fall
  // back to the right-most (edge-added) entry.
  const real = req.headers["x-real-ip"];
  if (typeof real === "string" && real.length) return real;
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length) return fwd.split(",").pop().trim();
  return "unknown";
}

async function handler(req, res) {
  if (req.method === "POST" && rejectCrossOrigin(req, res)) return;
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Use POST." });
  }

  prune();

  let email;
  try {
    const raw = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    // Honeypot: this field is hidden from people, so anything in it is a bot.
    if (typeof raw.website === "string" && raw.website.trim()) {
      return res.status(400).json({ error: "Malformed request." });
    }
    email = raw.email;
  } catch {
    return res.status(400).json({ error: "Malformed request." });
  }

  const check = validateEmail(email);
  if (!check.ok) return res.status(400).json({ error: check.error, field: "email" });

  if (!canReachVisitors()) {
    return res.status(503).json({
      error: "Email verification is not switched on yet.",
      code: "NO_PROVIDER",
    });
  }

  const ipKey = `verify:ip:${clientIp(req)}`;
  const ipLimit = await hourlyLimit(ipHits, ipKey, MAX_SENDS_PER_IP_HOUR);
  if (ipLimit.blocked) {
    return res.status(429).json({
      error: `Too many verification emails from this network. Try again in ${ipLimit.retryMins} minute${ipLimit.retryMins > 1 ? "s" : ""}.`,
    });
  }

  // A code was just sent: a second email within a minute would only confuse
  // people, and the first code is still valid.
  const addrKey = `verify:addr:${check.email}`;
  let sharedCooldown = null;
  if (hasDb()) {
    try {
      sharedCooldown = await hitLimit(`verify:cooldown:${check.email}`, 1, RESEND_AFTER_MS);
    } catch {
      sharedCooldown = null;
    }
  }
  if (sharedCooldown && sharedCooldown.blocked) {
    return res.status(429).json({ error: "A code was just sent to that address. Try again in a minute." });
  }
  if (!sharedCooldown) {
    const lastSend = (addrHits.get(addrKey) || []).at(-1) || 0;
    if (Date.now() - lastSend < RESEND_AFTER_MS) {
      const wait = Math.ceil((RESEND_AFTER_MS - (Date.now() - lastSend)) / 1000);
      return res.status(429).json({
        error: `A code was just sent to that address. Try again in ${wait} second${wait > 1 ? "s" : ""}.`,
      });
    }
  }

  const addrLimit = await hourlyLimit(addrHits, addrKey, MAX_SENDS_PER_ADDRESS_HOUR);
  if (addrLimit.blocked) {
    return res.status(429).json({
      error: `We already sent several codes to that address. Try again in ${addrLimit.retryMins} minute${addrLimit.retryMins > 1 ? "s" : ""}, or use a different address.`,
    });
  }

  const code = newCode();

  const result = await send({
    to: check.email,
    subject: `${code} is your kernscan verification code`,
    text: [
      `Your kernscan verification code is ${code}`,
      ``,
      `Enter it on the scan page to receive your security report.`,
      `The code expires in 10 minutes.`,
      ``,
      `If you did not request a scan, you can ignore this email.`,
    ].join("\n"),
    html: `<!doctype html><html><body style="margin:0;padding:24px;background:#0a0a0b;font-family:-apple-system,Segoe UI,Inter,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px;background:#161618;border:1px solid #242427;border-radius:14px;">
<tr><td style="padding:32px;">
<p style="margin:0 0 20px;font:600 16px/1 -apple-system,Segoe UI,Inter,sans-serif;color:#f0f0f2;letter-spacing:-0.02em;">kernscan</p>
<p style="margin:0 0 8px;font:400 14px/1.6 -apple-system,Segoe UI,Inter,sans-serif;color:#a0a0a8;">Your verification code is</p>
<p style="margin:0 0 20px;font:600 34px/1 -apple-system,Segoe UI,Inter,sans-serif;color:#7fe0bd;letter-spacing:8px;">${code}</p>
<p style="margin:0;font:400 13px/1.6 -apple-system,Segoe UI,Inter,sans-serif;color:#68686e;">This expires in 10 minutes. If you did not request a scan, you can ignore this email.</p>
</td></tr></table></td></tr></table></body></html>`,
  });

  if (!result.sent) {
    console.warn(`[verify] could not send code to ${maskEmail(check.email)}: ${result.reason}`);
    return res.status(502).json({
      error: "We could not send that code. Please try again in a moment.",
      code: "SEND_FAILED",
    });
  }

  // The browser holds the signed token; the server keeps nothing.
  res.setHeader("Set-Cookie", cookieHeader(issueToken(code, check.email), TOKEN_TTL_SECONDS));
  return res.status(200).json({ sent: true, email: check.email });
}

export default instrument("verify", handler);
