/* ============================================================
   kernscan - browser sessions
   Sign-in is passwordless: the visitor proves they own an address
   with a one-time code, and we hand their browser a random token.
   The database stores only the token's SHA-256 hash, so a dump of
   the sessions table cannot be replayed as a login.
   ============================================================ */

import crypto from "node:crypto";
import { query } from "./db.js";
import { ensureAuthSchema } from "./authSchema.js";

const COOKIE = "kv_session";
const SESSION_SECONDS = 30 * 24 * 60 * 60; // 30 days

export function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function readCookie(req, name) {
  const header = req.headers && req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return rest.join("=");
  }
  return null;
}

/** Mint a session for userId and return the Set-Cookie value. */
export async function startSession(userId) {
  const token = crypto.randomBytes(32).toString("base64url");
  await query(
    "insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + interval '30 days')",
    [hashToken(token), userId],
  );
  return {
    token,
    cookie: `${COOKIE}=${token}; Max-Age=${SESSION_SECONDS}; Path=/; HttpOnly; Secure; SameSite=Lax`,
  };
}

function readBearer(req) {
  const header = req.headers && req.headers.authorization;
  if (typeof header !== "string") return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

/** Delete the current session (if any) and clear the cookie. */
export async function endSession(req, res) {
  const token = readCookie(req, COOKIE) || readBearer(req);
  if (token) {
    await query("delete from sessions where token_hash = $1", [hashToken(token)]);
  }
  res.setHeader(
    "Set-Cookie",
    `${COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax`,
  );
}

/** The signed-in user for this request, or null. */
export async function sessionUser(req) {
  const token = readCookie(req, COOKIE) || readBearer(req);
  if (!token) return null;
  await ensureAuthSchema();
  const rows = await query(
    `select u.id, u.email, u.name, (u.password_hash is not null) as has_password, u.created_at
       from sessions s
       join users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now()`,
    [hashToken(token)],
  );
  return rows[0] || null;
}
