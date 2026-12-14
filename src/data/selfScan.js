/* ============================================================
   Kernveil - a real scan of kernveil.vercel.app
   Captured with the same scanner the free scan uses
   (api/_lib/scanCore.js) on 2026-12-14. Published as-is,
   including the findings that are still open. Regenerate by running
   the scanner against the live domain - never edit by hand.
   ============================================================ */

export const SELF_SCAN = {
  host: "kernveil.vercel.app",
  scannedAt: "2026-12-14T17:42:41.566Z",
  score: 78,
  grade: "B",
  totals: { fail: 1, warn: 4, pass: 5, unknown: 1 },
  checks: [
    {
      rule: "dmarc",
      title: "DMARC policy",
      status: "fail",
      summary: "No DMARC policy. Spoofed mail from your domain is not reported or blocked anywhere.",
      evidence: [{ key: "_dmarc record", value: "absent" }],
      fix: "Publish a DMARC record at _dmarc with p=reject once SPF and DKIM are reliable.",
    },
    {
      rule: "spf",
      title: "SPF record",
      status: "warn",
      summary: "No SPF record found. Anyone can spoof mail from your domain.",
      evidence: [{ key: "TXT record", value: "absent" }],
      fix: "Add a v=spf1 record listing only your real mail servers and end it with -all.",
    },
    {
      rule: "dnssec",
      title: "DNSSEC",
      status: "warn",
      summary: "No DNSSEC - DNS answers can be spoofed or tampered with in transit (cache poisoning, forged records).",
      evidence: [{ key: "DS record", value: "absent" }],
      fix: "Enable DNSSEC at your DNS provider and publish the DS record at your registrar.",
    },
    {
      rule: "caa",
      title: "CAA records",
      status: "warn",
      summary: "No CAA records - any certificate authority may issue a certificate for this domain.",
      evidence: [{ key: "CAA", value: "absent" }],
      fix: "Add CAA records naming the certificate authorities you actually use (e.g. Let's Encrypt) and forbid the rest.",
    },
    {
      rule: "mx",
      title: "Mail routing (MX)",
      status: "warn",
      summary: "No MX records - mail to this domain bounces. If it should not receive mail, publish a null MX (0 .) to say so explicitly.",
      evidence: [{ key: "MX", value: "absent" }],
      fix: "Point MX records at mail hosts that still exist, and remove or publish a null MX for lapsed services.",
    },
    {
      rule: "dkim",
      title: "DKIM signing",
      status: "unknown",
      summary: "No DKIM key found on the common selectors. If you send mail, sign it - providers often choose other selectors.",
      evidence: [{ key: "Selectors tried", value: "default, google, selector1, selector2, k1, s1" }],
      fix: null,
    },
    {
      rule: "https-enforced",
      title: "HTTPS enforcement",
      status: "pass",
      summary: "HTTPS is enforced and HSTS is set.",
      evidence: [{ key: "HSTS", value: "max-age=63072000; includeSubDomains; preload" }],
      fix: null,
    },
    {
      rule: "tls-certificate",
      title: "TLS certificate",
      status: "pass",
      summary: "The certificate chain validated successfully.",
      evidence: null,
      fix: null,
    },
    {
      rule: "security-headers",
      title: "Security headers",
      status: "pass",
      summary: "All recommended browser security headers are present.",
      evidence: null,
      fix: null,
    },
    {
      rule: "security-txt",
      title: "security.txt",
      status: "pass",
      summary: "A security.txt is published at /.well-known/security.txt, so researchers know how to report an issue.",
      evidence: null,
      fix: null,
    },
    {
      rule: "exposed-files",
      title: "Exposed sensitive files",
      status: "pass",
      summary: "No common sensitive files are publicly reachable (5 paths checked).",
      evidence: null,
      fix: null,
    },
  ],
};
