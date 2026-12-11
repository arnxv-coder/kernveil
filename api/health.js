import { providerStatus } from "./lib/mailer.js";

/**
 * Liveness + configuration check. Booleans only: it says whether email is
 * set up without ever exposing a key. Useful when a visitor reports that a
 * code never arrived.
 */
export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({
    ok: true,
    mail: providerStatus(),
    verifySecret: Boolean(process.env.VERIFY_SECRET),
    commit: process.env.VERCEL_GIT_COMMIT_SHA || null,
  });
}
