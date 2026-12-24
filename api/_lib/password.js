/* ============================================================
   kernscan - passwords
   Stored as scrypt hashes (Node's built-in crypto, no extra
   dependency): scrypt$N$r$p$salt$hash, both parts base64url.
   The parameters travel with each hash, so they can be raised later
   without invalidating existing accounts.
   ============================================================ */

import crypto from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(crypto.scrypt);

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64, maxmem: 64 * 1024 * 1024 };

// The shortest, most-guessed passwords. Anything here is refused even when
// it happens to satisfy the length and character rules ("password1" does).
const COMMON = new Set([
  "password", "password1", "password12", "password123", "password1234", "passw0rd", "p@ssw0rd", "p@ssword1",
  "12345678", "123456789", "1234567890", "87654321", "11111111", "00000000",
  "qwerty12", "qwerty123", "qwerty1234", "qwertyui", "1q2w3e4r", "1qaz2wsx", "zaq12wsx", "q1w2e3r4",
  "iloveyou1", "admin123", "administrator1", "welcome1", "welcome123", "letmein1", "monkey123",
  "dragon123", "football1", "baseball1", "sunshine1", "princess1", "abc12345", "abcd1234", "changeme1",
  "trustno1", "whatever1", "superman1", "batman123", "starwars1", "master123", "shadow123", "michael1",
  "jennifer1", "computer1", "internet1", "freedom1", "hello123", "secret123", "test1234", "kernscan1",
]);

/** Policy check for a new password. Returns { ok } or { ok: false, error }. */
export function validatePassword(password, email = "") {
  if (typeof password !== "string" || !password) {
    return { ok: false, error: "Enter a password." };
  }
  if (password.length < PASSWORD_MIN) {
    return { ok: false, error: `Use at least ${PASSWORD_MIN} characters for your password.` };
  }
  if (password.length > PASSWORD_MAX) {
    return { ok: false, error: `Keep your password under ${PASSWORD_MAX} characters.` };
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return { ok: false, error: "Include at least one letter and one number." };
  }
  const lowered = password.toLowerCase();
  if (COMMON.has(lowered) || /^(.)\1+$/.test(password)) {
    return { ok: false, error: "That password is too easy to guess. Choose another." };
  }
  const local = String(email || "").split("@")[0].toLowerCase();
  if (local.length >= 3 && lowered.includes(local)) {
    return { ok: false, error: "Your password should not contain your email address." };
  }
  return { ok: true };
}

/** Hash a password for storage. */
export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = await scryptAsync(String(password).normalize("NFKC"), salt, SCRYPT.keylen, {
    N: SCRYPT.N,
    r: SCRYPT.r,
    p: SCRYPT.p,
    maxmem: SCRYPT.maxmem,
  });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

/** Constant-time check of a password against a stored hash. Never throws. */
export async function verifyPassword(password, stored) {
  try {
    if (typeof stored !== "string") return false;
    const parts = stored.split("$");
    if (parts.length !== 6 || parts[0] !== "scrypt") return false;
    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
    const salt = Buffer.from(parts[4], "base64url");
    const expected = Buffer.from(parts[5], "base64url");
    if (!salt.length || !expected.length) return false;
    const derived = await scryptAsync(String(password).normalize("NFKC"), salt, expected.length, {
      N,
      r,
      p,
      maxmem: SCRYPT.maxmem,
    });
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

let dummyHash = null;

/**
 * Spend the same work as a real verification when the account does not
 * exist (or has no password yet), so response time does not reveal which
 * addresses are registered.
 */
export async function burnPasswordCheck(password) {
  if (!dummyHash) dummyHash = await hashPassword("kernscan-timing-equaliser-1");
  await verifyPassword(password, dummyHash);
}
