/* ============================================================
   Accounts
   One endpoint with actions, so the 12-function Vercel limit keeps
   breathing room:

     POST /api/auth?action=register  { name, email, password }  -> creates the account and signs in
     POST /api/auth?action=login     { email, password }        -> signs in with a password
     POST /api/auth?action=request   { email }                  -> emails a one-time code
     POST /api/auth?action=verify    { email, code }            -> signs in with the code (creates the account if new)
     GET  /api/auth?action=me                                   -> user + history
     POST /api/auth?action=logout                               -> drops the session

   Passwords are hashed with Argon2id (api/_lib/password.js; older scrypt
   hashes are upgraded on sign-in). The emailed code stays as the
   passwordless alternative to sign-in.
   ============================================================ */

import { canReachVisitors, send } from "./_lib/mailer.js";
import { validateEmail } from "./_lib/emailGuard.js";
import { issueToken, checkToken, newCode, cookieHeader, tokenFromCookie } from "./_lib/verifyToken.js";
import { hasDb, query } from "./_lib/db.js";
import { rejectCrossOrigin } from "./_lib/originGuard.js";
import { hitLimit, getPlan } from "./_lib/store.js";
import { maskEmail } from "./_lib/logSafe.js";
import { startSession, endSession, sessionUser } from "./_lib/session.js";
import { PLANS, planFor } from "./_lib/plans.js";
import { hashPassword, verifyPassword, validatePassword, burnPasswordCheck, needsRehash } from "./_lib/password.js";
import { ensureAuthSchema } from "./_lib/authSchema.js";
import { instrument, logEvent } from "./_lib/log.js";

const TOKEN_TTL_SECONDS = 10 * 60;
const HOUR_MS = 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const RESEND_AFTER_MS = 60 * 1000;
const MAX_SENDS_PER_IP_HOUR = 10;
const MAX_SENDS_PER_ADDRESS_HOUR = 5;
const MAX_REGISTER_PER_IP_HOUR = 10;
const MAX_LOGIN_PER_IP = 40;
const MAX_LOGIN_PER_ADDRESS = 10;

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

/** Display name for the account. Kept short and stripped of control characters. */
export function cleanName(input) {
  const name = String(input || "").replace(/\s+/g, " ").trim();
  if (!name) return { ok: false, error: "Enter your name.", field: "name" };
  if (name.length < 2) return { ok: false, error: "Your name should be at least 2 characters.", field: "name" };
  if (name.length > 60) return { ok: false, error: "Keep your name under 60 characters.", field: "name" };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f<>]/.test(name)) {
    return { ok: false, error: "That name contains characters we cannot use.", field: "name" };
  }
  return { ok: true, name };
}

async function register(req, res) {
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

  const nameCheck = cleanName(raw.name);
  if (!nameCheck.ok) return res.status(400).json({ error: nameCheck.error, field: "name" });

  const emailCheck = validateEmail(raw.email);
  if (!emailCheck.ok) return res.status(400).json({ error: emailCheck.error, field: "email" });

  const passwordCheck = validatePassword(raw.password, emailCheck.email);
  if (!passwordCheck.ok) return res.status(400).json({ error: passwordCheck.error, field: "password" });

  if (!hasDb()) {
    return res.status(503).json({
      error: "Accounts are not available on this deployment yet.",
      code: "NO_DATABASE",
    });
  }
  await ensureAuthSchema();

  const ip = await limit(`auth:register:ip:${clientIp(req)}`, MAX_REGISTER_PER_IP_HOUR, HOUR_MS);
  if (ip.blocked) {
    return res.status(429).json({
      error: `Too many accounts created from this network. Try again in ${ip.retryMins} minute${ip.retryMins > 1 ? "s" : ""}.`,
    });
  }

  const existing = await query(
    "select id, email, name, password_hash from users where lower(email) = lower($1)",
    [emailCheck.email],
  );
  const taken = { error: "An account with this email already exists. Log in instead.", field: "email", code: "EMAIL_TAKEN" };
  if (existing[0] && existing[0].password_hash) {
    return res.status(409).json(taken);
  }

  const passwordHash = await hashPassword(raw.password);
  let user;
  if (existing[0]) {
    // Passwordless account claiming a password: same person, new credential.
    const rows = await query(
      `update users set name = $2, password_hash = $3, last_seen_at = now()
        where id = $1
        returning id, email, name, created_at`,
      [existing[0].id, nameCheck.name, passwordHash],
    );
    user = rows[0];
  } else {
    const rows = await query(
      `insert into users (email, name, password_hash) values ($1, $2, $3)
       on conflict (email) do nothing
       returning id, email, name, created_at`,
      [emailCheck.email, nameCheck.name, passwordHash],
    );
    user = rows[0];
  }
  if (!user) return res.status(409).json(taken);

  const sessionCookie = await startSession(user.id);
  res.setHeader("Set-Cookie", sessionCookie);
  return res.status(200).json({ ok: true, user: { email: user.email, name: user.name || nameCheck.name } });
}

async function login(req, res) {
  let raw;
  try {
    raw = readBody(req);
  } catch {
    return res.status(400).json({ error: "Malformed request." });
  }
  if (typeof raw.website === "string" && raw.website.trim()) {
    return res.status(400).json({ error: "Malformed request." });
  }

  const emailCheck = validateEmail(raw.email);
  if (!emailCheck.ok) return res.status(400).json({ error: emailCheck.error, field: "email" });

  const password = typeof raw.password === "string" ? raw.password : "";
  if (!password) return res.status(400).json({ error: "Enter your password.", field: "password" });
  if (password.length > 1024) return res.status(400).json({ error: "Email or password is incorrect.", field: "password" });

  if (!hasDb()) {
    return res.status(503).json({
      error: "Sign-in is not available on this deployment yet.",
      code: "NO_DATABASE",
    });
  }
  await ensureAuthSchema();

  const ip = await limit(`auth:login:ip:${clientIp(req)}`, MAX_LOGIN_PER_IP, LOGIN_WINDOW_MS);
  if (ip.blocked) {
    return res.status(429).json({
      error: `Too many sign-in attempts from this network. Try again in ${ip.retryMins} minute${ip.retryMins > 1 ? "s" : ""}.`,
    });
  }
  const addr = await limit(`auth:login:addr:${emailCheck.email}`, MAX_LOGIN_PER_ADDRESS, LOGIN_WINDOW_MS);
  if (addr.blocked) {
    return res.status(429).json({
      error: `Too many sign-in attempts for that account. Try again in ${addr.retryMins} minute${addr.retryMins > 1 ? "s" : ""}, or sign in with an email code.`,
    });
  }

  const rows = await query(
    "select id, email, name, password_hash from users where lower(email) = lower($1)",
    [emailCheck.email],
  );
  const user = rows[0];
  if (!user || !user.password_hash) {
    // Same work and same answer as a wrong password, so neither timing nor
    // wording reveals whether the address has an account.
    await burnPasswordCheck(password);
    return res.status(401).json({ error: "Email or password is incorrect.", field: "password" });
  }

  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) {
    return res.status(401).json({ error: "Email or password is incorrect.", field: "password" });
  }

  // Transparent upgrade: legacy scrypt hashes (and older Argon2id params)
  // are replaced with the current Argon2id cost on the next sign-in.
  if (needsRehash(user.password_hash)) {
    try {
      const upgraded = await hashPassword(password);
      await query("update users set password_hash = $1 where id = $2", [upgraded, user.id]);
      logEvent("info", "password_rehashed", { userId: user.id, algorithm: "argon2id" });
    } catch (e) {
      console.warn("[auth] password rehash skipped:", e && e.message);
    }
  }

  await query("update users set last_seen_at = now() where id = $1", [user.id]);
  const sessionCookie = await startSession(user.id);
  res.setHeader("Set-Cookie", sessionCookie);
  return res.status(200).json({ ok: true, user: { email: user.email, name: user.name || null } });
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
    subject: `${code} is your kernscan sign-in code`,
    text: [
      `Your kernscan sign-in code is ${code}`,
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

  await ensureAuthSchema();
  const rows = await query(
    `insert into users (email) values ($1)
     on conflict (email) do update set last_seen_at = now()
     returning id, email, name, created_at`,
    [check.email],
  );
  const user = rows[0];

  const sessionCookie = await startSession(user.id);
  // The one-time code cookie has done its job.
  res.setHeader("Set-Cookie", [
    sessionCookie,
    "kv_token=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax",
  ]);

  return res.status(200).json({ ok: true, user: { email: user.email, name: user.name || null } });
}

let authStage = "";
async function me(req, res) {
  if (!hasDb()) return res.status(503).json({ error: "Accounts are not available on this deployment yet.", code: "NO_DATABASE" });
  authStage = "schema";
  await ensureAuthSchema();
  authStage = "session";
  const user = await sessionUser(req);
  if (!user) return res.status(401).json({ user: null });

  authStage = "plan";
  const planId = planFor(await getPlan(user.email));
  const plan = PLANS[planId];
  authStage = "scans";
  const scans = await query(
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
      name: user.name || null,
      hasPassword: Boolean(user.has_password),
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

async function handler(req, res) {
  if (req.method === "POST" && rejectCrossOrigin(req, res)) return;
  const action = String((req.query && req.query.action) || "");

  try {
    if (action === "register" && req.method === "POST") return await register(req, res);
    if (action === "login" && req.method === "POST") return await login(req, res);
    if (action === "request" && req.method === "POST") return await requestCode(req, res);
    if (action === "verify" && req.method === "POST") return await verifyCode(req, res);
    if (action === "me" && req.method === "GET") return await me(req, res);
    if (action === "logout" && req.method === "POST") return await logout(req, res);
    return res.status(404).json({ error: "Unknown action." });
  } catch (e) {
    console.error("[auth] unexpected failure:", e);
    return res.status(500).json({ error: "Something went wrong on our side. Please try again.", code: authStage || "handler", detail: authStage ? String((e && e.message) || e) : undefined });
  }
}

export default instrument("auth", handler);
