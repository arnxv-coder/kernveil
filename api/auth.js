/* ============================================================
   Kernveil - accounts
   One endpoint with actions, so the 12-function Vercel limit keeps
   breathing room:

     POST /api/auth?action=request   { email }        -> emails a code
     POST /api/auth?action=verify    { email, code }  -> sets the session
     GET  /api/auth?action=me                         -> user + history
     POST /api/auth?action=logout                    -> drops the session

   There are no passwords: proving you own the address is the whole
   of both sign-up and sign-in.
   ============================================================ */

import { canReachVisitors, send } from "./_lib/mailer.js";
import { validateEmail } from "./_lib/emailGuard.js";
import { issueToken, checkToken, newCode, cookieHeader, tokenFromCookie } from "./_lib/verifyToken.js";
import { hasDb, query } from "./_lib/db.js";
import { hitLimit, getPlan } from "./_lib/store.js";
import { maskEmail } from "./_lib/logSafe.js";
import { startSession, endSession, sessionUser } from "./_lib/session.js";
import { PLANS, planFor } from "./_lib/plans.js";

const TOKEN_TTL_SECONDS = 10 * 60;
const HOUR_MS = 60 * 60 * 1000;
const RESEND_AFTER_MS = 60 * 1000;
const MAX_SENDS_PER_IP_HOUR = 10;
const MAX_SENDS_PER_ADDRESS_HOUR = 5;

// Fallback buckets when the database is not configured (per instance only).
const memory = new Map();

function memoryHit(key, max, windowMs) {
  const now = Date.now();
  const entry = memory.get(key);
  if (!entry || now - entry.start > windowMs) {
    memory.set(key, { start: now, count: 1 });
    return { blocked: false, retryMins: 0 };
  }
  entry.count += 1;
  if (entry.count > max) {
    return { blocked: true, retryMins: Math.max(1, Math.ceil((entry.start + windowMs - now) / 60000)) };
  }
  return { blocked: false, retryMins: 0 };
}

async function limit(key, max, windowMs) {
  if (hasDb()) {
    try {
      return await hitLimit(key, max, windowMs);
    } catch {
      // fall through to memory
    }
  }
  return memoryHit(key, max, windowMs);
}

function clientIp(req) {
  const real = req.headers["x-real-ip"];
  if (typeof real === "string" && real.length) return real;
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length) return fwd.split(",").pop().trim();
  return "unknown";
}

function readBody(req) {
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  return req.body || {};
}

async function requestCode(req, res) {
  let raw;
  try {
    raw = readBody(req);
  } catch {
    return res.status(400).json({ error: "Malformed request." });
  }
  // Honeypot: hidden from people, so anything in it is a bot.
  if (typeof raw.website === "string" && raw.website.trim()) {
    return res.status(400).json({ error: "Malformed request." });
  }

  const check = validateEmail(raw.email);
  if (!check.ok) return res.status(400).json({ error: check.error, field: "email" });

  if (!canReachVisitors()) {
    return res.status(503).json({
      error: "Sign-in email is not switched on yet.",
      code: "NO_PROVIDER",
    });
  }

  const ip = await limit(`auth:ip:${clientIp(req)}`, MAX_SENDS_PER_IP_HOUR, HOUR_MS);
  if (ip.blocked) {
    return res.status(429).json({
      error: `Too many sign-in emails from this network. Try again in ${ip.retryMins} minute${ip.retryMins > 1 ? "s" : ""}.`,
    });
  }

  const cooldown = await limit(`auth:cooldown:${check.email}`, 1, RESEND_AFTER_MS);
  if (cooldown.blocked) {
    return res.status(429).json({ error: "A code was just sent to that address. Try again in a minute." });
  }

  const addr = await limit(`auth:addr:${check.email}`, MAX_SENDS_PER_ADDRESS_HOUR, HOUR_MS);
  if (addr.blocked) {
    return res.status(429).json({
      error: `We already sent several codes to that address. Try again in ${addr.retryMins} minute${addr.retryMins > 1 ? "s" : ""}, or use a different address.`,
    });
  }

  const code = newCode();
  const result = await send({
    to: check.email,
    subject: `${code} is your Kernveil sign-in code`,
    text: [
      `Your Kernveil sign-in code is ${code}`,
      ``,
      `Enter it on the sign-in page. The code expires in 10 minutes.`,
      ``,
      `If you did not ask to sign in, you can ignore this email.`,
    ].join("\n"),
  });

  if (!result.sent) {
    console.warn(`[auth] could not send code to ${maskEmail(check.email)}: ${result.reason}`);
    return res.status(502).json({
      error: "We could not send that code. Please try again in a moment.",
      code: "SEND_FAILED",
    });
  }

  res.setHeader("Set-Cookie", cookieHeader(issueToken(code, check.email), TOKEN_TTL_SECONDS));
  return res.status(200).json({ sent: true, email: check.email });
}

async function verifyCode(req, res) {
  let raw;
  try {
    raw = readBody(req);
  } catch {
    return res.status(400).json({ error: "Malformed request." });
  }

  const check = validateEmail(raw.email);
  if (!check.ok) return res.status(400).json({ error: check.error, field: "email" });
  if (!raw.code || typeof raw.code !== "string") {
    return res.status(400).json({ error: "Enter the code from the email.", field: "code" });
  }

  if (!hasDb()) {
    // Sessions live in the database; without it there is nowhere to remember
    // a sign-in, and pretending otherwise would log people out at random.
    return res.status(503).json({
      error: "Sign-in is not available on this deployment yet.",
      code: "NO_DATABASE",
    });
  }

  const token = tokenFromCookie(req.headers.cookie);
  const result = checkToken(token, check.email, raw.code);
  if (!result.ok) {
    // Forward the refreshed token so failed attempts are counted.
    if (result.token) {
      res.setHeader("Set-Cookie", cookieHeader(result.token, TOKEN_TTL_SECONDS));
    }
    return res.status(401).json({ error: result.error, field: "code", locked: Boolean(result.locked) });
  }

  const { rows } = await query(
    `insert into users (email) values ($1)
     on conflict (email) do update set last_seen_at = now()
     returning id, email, created_at`,
    [check.email],
  );
  const user = rows[0];

  const sessionCookie = await startSession(user.id);
  // The one-time code cookie has done its job.
  res.setHeader("Set-Cookie", [
    sessionCookie,
    "kv_token=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax",
  ]);

  return res.status(200).json({ ok: true, user: { email: user.email } });
}

async function me(req, res) {
  if (!hasDb()) return res.status(503).json({ error: "Accounts are not available on this deployment yet.", code: "NO_DATABASE" });
  const user = await sessionUser(req);
  if (!user) return res.status(401).json({ user: null });

  const planId = planFor(await getPlan(user.email));
  const plan = PLANS[planId];
  const { rows: scans } = await query(
    `select s.id, s.host, s.score, s.grade, s.created_at
       from leads l
       join scans s on s.id = l.scan_id
      where lower(l.email) = lower($1)
      order by l.created_at desc
      limit 10`,
    [user.email],
  );

  return res.status(200).json({
    user: {
      email: user.email,
      createdAt: user.created_at,
      plan: { id: plan.id, name: plan.name, deepPerWeek: plan.deepPerWeek },
      scans: scans.map((s) => ({
        id: s.id,
        host: s.host,
        score: s.score,
        grade: s.grade,
        at: s.created_at,
      })),
    },
  });
}

async function logout(req, res) {
  if (hasDb()) await endSession(req, res);
  else res.setHeader("Set-Cookie", "kv_session=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax");
  return res.status(200).json({ ok: true });
}

export default async function handler(req, res) {
  const action = String((req.query && req.query.action) || "");

  try {
    if (action === "request" && req.method === "POST") return await requestCode(req, res);
    if (action === "verify" && req.method === "POST") return await verifyCode(req, res);
    if (action === "me" && req.method === "GET") return await me(req, res);
    if (action === "logout" && req.method === "POST") return await logout(req, res);
    return res.status(404).json({ error: "Unknown action." });
  } catch (e) {
    console.error("[auth] unexpected failure:", e);
    return res.status(500).json({ error: "Something went wrong on our side. Please try again." });
  }
}
