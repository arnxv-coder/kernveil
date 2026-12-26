---
description: API error format, status codes and rate limits for kernscan.in endpoints.
---

# Errors & rate limits

## Error format

Errors are JSON objects with an `error` message suitable to show to a person. Some add a `field` naming the form input and/or a machine-readable `code`.

```json
{
  "error": "An account with this email already exists. Log in instead.",
  "field": "email",
  "code": "EMAIL_TAKEN"
}
```

| Status | Meaning |
| --- | --- |
| `200` | Success (some non-fatal cases also use `200`, such as an unresolvable domain or an ignored webhook event) |
| `400` | Invalid JSON, failed validation, bad plan/kind/action, or unpaid/invalid order |
| `401` | Missing/expired session; invalid email code; invalid webhook signature |
| `403` | Cross-origin request (`Cross-origin requests are not allowed.`) |
| `404` | Unknown `/api/auth` action |
| `405` | Wrong HTTP method; check the `Allow` header |
| `409` | Email already registered |
| `429` | Rate limited or quota exhausted; check `Retry-After` and `retryMins` |
| `500` | Unexpected server error: `Something went wrong on our side. Please try again.` |
| `502` | Mail provider refused to send |
| `503` | Feature not configured, database unavailable, or scanner busy (`Retry-After: 10`) |

## Error codes

| Code | Endpoint | Meaning |
| --- | --- | --- |
| `EMAIL_TAKEN` | `/api/auth` register | Email already has an account |
| `NO_DATABASE` | `/api/auth` register, login, me | Database not attached |
| `NO_PROVIDER` | `/api/auth` request, `/api/verify` | No mail provider configured |
| `SEND_FAILED` | `/api/auth` request, `/api/verify` | Email send failed |
| `UNAUTHENTICATED` | `/api/quota` | No valid session |
| `BAD_KIND` | `/api/quota` | Consume kind is not `codebase` |
| `UNKNOWN_ACTION` | `/api/quota` | Action other than `status`/`consume` |
| `DEEP_QUOTA` | `/api/quota`, `/api/scan` | Weekly advanced-scan allowance exhausted |
| `NO_WEBHOOK_SECRET` | `/api/razorpay-webhook` | Webhook secret not configured |

## Rate limits

Limits are stored in the shared `rate_limits` table when a database is configured and fall back to per-instance memory if the database is unavailable. Per-instance limits reset when a serverless instance is recycled.

| Scope | Limit | Applies to |
| --- | --- | --- |
| `scan:ip:<ip>` | 30/hour (`SCAN_RATE_MAX`) | Standard website scans |
| `scan:ip:<ip>` | `max(4, floor(limit / 2))` — 15 by default | Premium website scans |
| `scan:ip:<ip>` | `max(4, floor(limit / 3))` — 10 by default | Deep website scans |
| `scan:email:<email>` | 6/hour (`SCAN_EMAIL_RATE_MAX`) | Verified full reports per address |
| In-flight scans | 4 per instance (`SCAN_MAX_IN_FLIGHT`) | All website scans |
| Deep quota | 2 / 7 / 25 / 50 per sliding 7 days | Premium/deep scans per plan |
| `verify:ip:<ip>` | 5/hour | Verification emails |
| `verify:addr:<email>` | 3/hour, 60-second cooldown | Verification emails |
| `auth:register` | 10/hour per network | Account registration |
| `auth:login` | 40/15 minutes per network, 10/15 minutes per account | Password login |
| `auth:code` | 10/hour per network, 5/hour per address, 60-second cooldown | Email sign-in codes |
| `checkout:ip:<ip>` | 20 / 10 minutes | Checkout create and verify |
| `deep:email:<email>`, `deep:ip:<ip>` | Plan allowance per sliding 7 days | Premium/deep website scans |
| `codebase:<email>` | Plan allowance per sliding 7 days | CLI codebase scans |
| Vitals | 60 / minute per IP (per instance) | `POST /api/vitals` |

## Idempotency

- `/api/razorpay-webhook` — `x-razorpay-event-id`, 24-hour window.
- `/api/checkout` — `Idempotency-Key` header (or derived key), 24-hour window.

Replaying the same key returns the stored response instead of repeating the action.

## Security headers

The site sends `Content-Security-Policy`, `Strict-Transport-Security` (two years, includeSubDomains, preload), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` and `Permissions-Policy: camera=(), microphone=(), geolocation=()`. See [Security](/security) for the full policy.
