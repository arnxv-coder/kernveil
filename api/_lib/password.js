/* ============================================================
   kernscan - passwords
   New hashes use Argon2id (OWASP 19 MiB / t=2 / p=1, 32-byte tag):
     argon2id$v=19$m=19456,t=2,p=1$<salt b64url>$<hash b64url>
   Computed with Node's native crypto.argon2 when the runtime has it,
   otherwise the audited pure-JS @noble/hashes implementation with the
   exact same parameters. Hashes from the earlier scrypt era
   (scrypt$N$r$p$salt$hash) still verify and are upgraded on next
   successful sign-in via needsRehash().
   ============================================================ */

import crypto from "node:crypto";
import { promisify } from "node:util";
import { argon2idAsync } from "@noble/hashes/argon2.js";

const scryptAsync = promisify(crypto.scrypt);

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

const ARGON = { t: 2, m: 19456, p: 1, dkLen: 32, version: 19 };
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64, maxmem: 64 * 1024 * 1024 };

const NATIVE_ARGON = typeof crypto.argon2 === "function";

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

function argon2idNative(password, salt, params) {
  return new Promise((resolve, reject) => {
    crypto.argon2(
      "argon2id",
      {
        message: password,
        nonce: salt,
        parallelism: params.p,
        tagLength: params.dkLen,
        memory: params.m,
        passes: params.t,
      },
      (err, derived) => (err ? reject(err) : resolve(new Uint8Array(derived))),
    );
  });
}

async function deriveArgon2id(password, salt, params) {
  if (NATIVE_ARGON) {
    try {
      return await argon2idNative(password, salt, params);
    } catch {
      // Fall through to the portable implementation on unexpected native errors.
    }
  }
  return argon2idAsync(password, salt, {
    t: params.t,
    m: params.m,
    p: params.p,
    dkLen: params.dkLen,
    version: params.version,
  });
}

/** Hash a password for storage with Argon2id. */
export async function hashPassword(password) {
  const salt = new Uint8Array(crypto.randomBytes(16));
  const message = new TextEncoder().encode(String(password).normalize("NFKC"));
  const derived = await deriveArgon2id(message, salt, ARGON);
  return [
    "argon2id",
    `v=${ARGON.version}`,
    `m=${ARGON.m},t=${ARGON.t},p=${ARGON.p}`,
    Buffer.from(salt).toString("base64url"),
    Buffer.from(derived).toString("base64url"),
  ].join("$");
}

function parseArgon2id(stored) {
  const parts = stored.split("$");
  if (parts.length !== 5 || parts[0] !== "argon2id" || parts[1] !== "v=19") return null;
  const m = /^m=(\d+),t=(\d+),p=(\d+)$/.exec(parts[2]);
  if (!m) return null;
  const params = { m: Number(m[1]), t: Number(m[2]), p: Number(m[3]), version: 19 };
  if (!Number.isInteger(params.m) || !Number.isInteger(params.t) || !Number.isInteger(params.p)) return null;
  if (params.m < 8 || params.m > 262144 || params.t < 1 || params.t > 10 || params.p < 1 || params.p > 16) return null;
  const salt = Buffer.from(parts[3], "base64url");
  const expected = Buffer.from(parts[4], "base64url");
  if (salt.length < 8 || expected.length < 16 || expected.length > 128) return null;
  return { params: { ...params, dkLen: expected.length }, salt, expected };
}

async function verifyLegacyScrypt(password, stored) {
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
}

/** Constant-time check of a password against a stored hash. Never throws. */
export async function verifyPassword(password, stored) {
  try {
    if (typeof stored !== "string") return false;
    if (stored.startsWith("argon2id$")) {
      const parsed = parseArgon2id(stored);
      if (!parsed) return false;
      const message = new TextEncoder().encode(String(password).normalize("NFKC"));
      const derived = await deriveArgon2id(message, parsed.salt, parsed.params);
      return (
        derived.length === parsed.expected.length &&
        crypto.timingSafeEqual(Buffer.from(derived), parsed.expected)
      );
    }
    if (stored.startsWith("scrypt$")) return await verifyLegacyScrypt(password, stored);
    return false;
  } catch {
    return false;
  }
}

/** True when a stored hash should be replaced after a successful sign-in. */
export function needsRehash(stored) {
  if (typeof stored !== "string") return true;
  const parsed = stored.startsWith("argon2id$") ? parseArgon2id(stored) : null;
  if (!parsed) return true;
  return (
    parsed.params.m !== ARGON.m ||
    parsed.params.t !== ARGON.t ||
    parsed.params.p !== ARGON.p ||
    parsed.params.dkLen !== ARGON.dkLen
  );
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
