import { providerStatus, brevoDiagnostics } from "./_lib/mailer.js";

/**
 * Liveness + configuration check. Booleans only: it says whether email is
 * set up - and whether Brevo accepts the key and knows the sender - without
 * ever exposing a key or an address. Useful when a visitor reports that a
 * code never arrived.
 */
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const brevo = await brevoDiagnostics();
  return res.status(200).json({
    ok: true,
    mail: { ...providerStatus(), ...brevo },
    verifySecret: Boolean(process.env.VERIFY_SECRET),
    commit: process.env.VERCEL_GIT_COMMIT_SHA || null,
  });
}
