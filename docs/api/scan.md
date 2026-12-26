---
description: POST /api/scan — run standard, premium or deep website scans; preview vs verified full report responses.
---

# POST /api/scan

Runs the website scanner against a hostname. Standard scans return a free preview; a full report is emailed after the visitor verifies their address. Premium and deep scans use the caller's weekly advanced-scan allowance.

## Request

```http
POST /api/scan
Content-Type: application/json

{
  "host": "example.com",
  "depth": "standard",
  "email": "you@example.com",
  "code": "123456"
}
```

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `host` | string | yes | Domain or URL. Scheme, path, port and userinfo are stripped; an internationalized name must be sent as ASCII/punycode |
| `depth` | string | no | `standard` (default), `premium` or `deep`. Any other value falls back to `standard` |
| `email` | string | no | Verified email address for a full report. Must be paired with `code` + the code cookie |
| `code` | string | with `email` | 6-digit code requested from [`/api/verify`](/api/verify) |
| `ref` | string | no | Campaign source, lowercased, `[a-z0-9_-]`, max 32 chars |
| `website` | string | no | Honeypot. If non-empty the request is rejected |

## What is scanned

- `standard` — 11 checks: HTTPS, TLS certificate, security headers, SPF, DKIM, DMARC, DNSSEC, CAA, MX, `security.txt`, exposed files.
- `premium` — standard **+ 3**: CORS policy, cookie attributes, CSP quality.
- `deep` — premium **+ 3**: HTTP methods / stack disclosure, redirect chain, subdomains.

Full rule details and fixes are in [Checks](/checks). Write operations are never performed: probes are limited to DNS and `GET`/`HEAD`/`OPTIONS`/`TRACE` policy checks.

## Behaviour

1. Rate limit by client IP (30/hour for standard; tighter for premium/deep).
2. If `email` is present, the code and cookie are validated first. A bad code returns `401` with `needsCode: true` and does not consume anything.
3. Premium/deep consumes one advanced scan before scanning. Blocked → `429 DEEP_QUOTA`.
4. Per-instance concurrency limit of 4 scans. Busy → `503` with `Retry-After: 10`.
5. Unverified standard previews of the same host may be served from a 120-second cache (`cached: true`).
6. Returns the preview immediately. For a verified request, the full report is emailed and saved.

Only public, resolvable addresses are scanned. Private, loopback, link-local and metadata addresses are refused.

## Preview response

```json
{
  "preview": {
    "host": "example.com",
    "depth": "standard",
    "resolvable": true,
    "score": 75,
    "grade": "B",
    "totals": { "pass": 8, "warn": 2, "fail": 1, "unknown": 0 }
  },
  "report": null,
  "gated": true
}
```

Unverified premium/deep responses also include the remaining allowance:

```json
{
  "preview": { "...": "..." },
  "report": null,
  "gated": true,
  "quota": {
    "plan": "free",
    "planName": "Free",
    "limit": 2,
    "used": 1,
    "remaining": 1,
    "resetsInMins": 0
  }
}
```

A domain with no public DNS records returns `200` with `preview.resolvable: false`, `score: null`, `report: null` and an explanatory `message`.

## Verified report response

When `email` + a valid `code`/cookie are sent:

```json
{
  "preview": { "...": "..." },
  "report": null,
  "gated": false,
  "verified": true,
  "emailed": true,
  "emailedTo": "you@example.com",
  "leadCaptured": true,
  "notified": true,
  "notifiedQueued": false,
  "reportRetryQueued": false,
  "saved": true,
  "quota": { "...": "..." }
}
```

| Field | Meaning |
| --- | --- |
| `report` | Normally `null` because the report was emailed. If email delivery failed, the full report is returned inline and retry jobs may be queued |
| `emailed` | Whether the report email was accepted by the provider |
| `notified` / `notifiedQueued` | Owner lead alert sent inline, or queued for retry |
| `reportRetryQueued` | Report email queued for a retry job |
| `saved` | Scan and lead were persisted in the database |

## Errors

| Status | Error | Cause |
| --- | --- | --- |
| `400` | `Enter a domain to scan.` | Missing `host` |
| `400` | `That does not look like a domain.` | Invalid hostname or unsupported TLD suffix |
| `400` | `That domain cannot be resolved publicly.` | No DNS answer |
| `400` | `That domain resolves to a private address and cannot be scanned.` | Private/loopback/metadata address |
| `400` | Email validation message, `field: "email"` | Invalid address |
| `401` | `Enter the code from the email.` or `That code is invalid or has expired.`, `field: "code"`, `needsCode: true` | Missing or wrong email code |
| `429` | `Too many scans from this network. ...` | Per-IP window exceeded |
| `429` | `Too many reports requested for this email address. ...` | Per-email report limit (6/hour) |
| `429` | `Advanced scan limit reached (...)`, `code: "DEEP_QUOTA"` | Weekly allowance spent; body includes `quota` |
| `503` | `The scanner is busy right now. ...` | 4 scans already running on this instance |
| `500` | `Something went wrong on our side. Please try again.` | Unexpected failure |
