---
description: GET /api/health — liveness, integration configuration booleans, deployed commit and API latency summary.
---

# GET /api/health

Liveness and configuration probe. Returns `200` with JSON whenever the function runs. It never exposes secrets or email addresses: mail details are booleans and status names only.

```http
GET https://kernscan.in/api/health
```

```json
{
  "ok": true,
  "mail": {
    "brevo": true,
    "resend": false,
    "leadsEmail": true,
    "keyValid": true,
    "senderConfigured": true,
    "senderVerified": true
  },
  "verifySecret": true,
  "checkout": true,
  "webhook": true,
  "jobs": true,
  "redis": true,
  "commit": "1a2b3c4",
  "latency": {
    "samples": 120,
    "p50": 42,
    "p95": 180
  },
  "latency24h": {
    "samples": 8400,
    "p50": 38,
    "p95": 210
  }
}
```

| Field | Meaning |
| --- | --- |
| `mail.brevo` / `mail.resend` | Whether the provider's API key is configured |
| `mail.leadsEmail` | Whether `LEADS_EMAIL` is configured |
| `mail.keyValid` | Whether Brevo accepted the configured key |
| `mail.senderConfigured` | Whether a sender address is configured |
| `mail.senderVerified` | Whether Brevo reports that sender as verified |
| `verifySecret` | `VERIFY_SECRET` is set (signs report code cookies) |
| `checkout` | `VERCEL_RAZORPAY_KEY_ID` and `VERCEL_RAZORPAY_KEY_SECRET` are set |
| `webhook` | `VERCEL_RAZORPAY_WEBHOOK_SECRET` is set |
| `jobs` | `CRON_SECRET` or `ADMIN_SECRET` is set, so `/api/jobs` can authenticate |
| `redis` | `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set |
| `commit` | `VERCEL_GIT_COMMIT_SHA` of the deployment, or `null` |
| `latency` | In-process recent request latency snapshot (`samples`, `p50`, `p95`, `p99`) |
| `latency24h` | 24-hour aggregate from the database when a database is attached, otherwise `null` |

`Cache-Control: no-store` is always set.

No method restriction or authentication is implemented on this endpoint: it is safe to expose because it returns configuration booleans only. Do not add addresses, keys or detailed error strings to it.
