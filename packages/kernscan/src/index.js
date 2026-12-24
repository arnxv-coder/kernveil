/* kernscan scanner - the curated check set as a library.

   The engine is generated from the app's api/_lib/scanCore.js so the
   website and the package always run the same checks:

     npm run sync:scanner   (at the repo root)

   Everything is dependency-free and works on Node 18+. */
import {
  RULE_TITLES,
  isBlockedAddress,
  normalizeHost,
  parseAllowHeader,
  readCapped,
  scanHost,
  toPreview,
} from "./engine.js";
import { codeScan } from "./codeScan.js";
import { aiReview } from "./aiReview.js";

export { isBlockedAddress, normalizeHost, parseAllowHeader, readCapped, scanHost, toPreview, codeScan, aiReview };

/** Codebase scan tiers. Local libraries and CLIs can run every tier. */
export const CODE_TIERS = Object.freeze(["standard", "premium", "deep"]);

/** The checks every website scan runs. */
export const STANDARD_CHECK_IDS = Object.freeze([
  "https-enforced",
  "tls-certificate",
  "security-headers",
  "spf",
  "dkim",
  "dmarc",
  "dnssec",
  "caa",
  "mx",
  "security-txt",
  "exposed-files",
]);

/** Extra website checks added at Premium depth. */
export const PREMIUM_CHECK_IDS = Object.freeze(["cors-policy", "cookie-security", "csp-quality"]);

/** Extra website checks added at Deep depth. */
export const DEEP_CHECK_IDS = Object.freeze(["http-methods", "redirect-chain", "subdomains"]);

/**
 * The curated check set, in report order:
 * `{ id, title, tier: "standard" | "premium" | "deep" }`.
 */
export const CHECKS = Object.freeze(
  Object.entries(RULE_TITLES).map(([id, title]) => ({
    id,
    title,
    tier: DEEP_CHECK_IDS.includes(id) ? "deep" : PREMIUM_CHECK_IDS.includes(id) ? "premium" : "standard",
  }))
);

/**
 * Scans one host and returns the graded report.
 *
 * @param {string} host a domain name, with or without a scheme or path
 * @param {{ depth?: "standard" | "premium" | "deep" }} [options]
 * @returns {Promise<object>} `{ host, depth, scannedAt, dnsOk, addresses?, checks, score, grade, totals }`
 * @throws when the host is malformed or resolves to a private address
 */
export async function scan(host, options = {}) {
  return scanHost(host, { depth: options.depth === "deep" ? "deep" : options.depth === "premium" ? "premium" : "standard" });
}

export default scan;
