/* ============================================================
   kernscan - domain ownership verification.

   Before an active scan touches a domain, the visitor must prove
   they control it. Proof is a DNS TXT record at
   _kernscan-verify.<host> containing a one-time token issued by
   /api/ownership. This prevents scanning third-party domains
   without the owner's consent while keeping the free preview path
   available for anyone who just wants to see what's public.
   ============================================================ */

import { dohQuery } from "./scanCore.js";

/** Token TTL: ownership proof expires after one hour. */
const OWNERSHIP_TOKEN_TTL_SECONDS = 60 * 60;

/**
 * Issues a short-lived ownership token for a host. The visitor adds it as a
 * DNS TXT record at _kernscan-verify.<host> and then calls /api/ownership
 * with the same token to prove control.
 *
 * @returns {{ token: string, ttlSeconds: number, txtName: string }}
 */
export function issueOwnershipToken(host) {
  const token = crypto.randomUUID().replace(/-/g, "").slice(0, 24);
  return {
    token,
    ttlSeconds: OWNERSHIP_TOKEN_TTL_SECONDS,
    txtName: `_kernscan-verify.${host}`,
  };
}

/**
 * Checks whether the host's DNS TXT record at _kernscan-verify.<host>
 * contains the expected token. Returns { verified: true } when it does.
 *
 * @param {string} host
 * @param {string} token
 * @returns {{ verified: boolean, reason?: string }}
 */
export async function verifyOwnership(host, token) {
  if (!host || !token) {
    return { verified: false, reason: "Missing host or token." };
  }

  let json;
  try {
    json = await dohQuery("TXT", `_kernscan-verify.${host}`);
  } catch {
    return {
      verified: false,
      reason: `Could not query DNS TXT for _kernscan-verify.${host}.`,
    };
  }

  const records = (json.Answer || []).filter((r) => r.type === 16);
  if (!records.length) {
    return {
      verified: false,
      reason: `No TXT record found at _kernscan-verify.${host}. Add one containing the ownership token.`,
    };
  }

  const matched = records.some((r) => {
    const data = typeof r.data === "string" ? r.data : "";
    return data.includes(token) || data === token;
  });

  if (!matched) {
    return {
      verified: false,
      reason: `TXT record at _kernscan-verify.${host} does not contain the ownership token.`,
    };
  }

  return { verified: true };
}
