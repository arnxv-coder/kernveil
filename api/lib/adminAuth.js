/* ============================================================
   Kernveil - admin authentication.

   The admin surface is off by default: it only answers when
   ADMIN_SECRET is configured in the environment and the request
   carries the same value in the x-admin-secret header.
   ============================================================ */
import { createHash, timingSafeEqual } from "node:crypto";

function digest(value) {
  return createHash("sha256").update(String(value)).digest();
}

export function isAdmin(req) {
  const secret = process.env.ADMIN_SECRET;
  if (!secret) return false;
  const given = req && req.headers ? req.headers["x-admin-secret"] : "";
  if (typeof given !== "string" || !given) return false;
  // Compare fixed-length digests so neither content nor length leaks.
  return timingSafeEqual(digest(given), digest(secret));
}
