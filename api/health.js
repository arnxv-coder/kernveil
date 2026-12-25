import { providerStatus, brevoDiagnostics } from "./_lib/mailer.js";
import { latencySnapshot, latencySummary } from "./_lib/metrics.js";
import { hasDb } from "./_lib/db.js";
import { instrument } from "./_lib/log.js";

/**
 * Liveness + configuration check. Booleans only: it says whether email is
 * set up - and whether Brevo accepts the key and knows the sender - without
 * ever exposing a key or an address. Useful when a visitor reports that a
 * code never arrived. API latency (in-process snapshot + 24h p95 from the
 * database when attached) is exposed alongside it so slow endpoints are
 * visible without a separate dashboard.
 */
async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const brevo = await brevoDiagnostics();
  let latency24h = null;
  if (hasDb() && !process.env.VITEST) {
    latency24h = await latencySummary(24).catch(() => null);
  }
  return res.status(200).json({
    ok: true,
    mail: { ...providerStatus(), ...brevo },
    verifySecret: Boolean(process.env.VERIFY_SECRET),
    checkout: Boolean(process.env.VERCEL_RAZORPAY_KEY_ID && process.env.VERCEL_RAZORPAY_KEY_SECRET),
    webhook: Boolean(process.env.VERCEL_RAZORPAY_WEBHOOK_SECRET),
    jobs: Boolean(process.env.CRON_SECRET || process.env.ADMIN_SECRET),
    redis: Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN),
    commit: process.env.VERCEL_GIT_COMMIT_SHA || null,
    latency: latencySnapshot(),
    latency24h,
  });
}

export default instrument("health", handler);
