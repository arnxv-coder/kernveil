---
description: /api/quota — read and consume the signed-in account's weekly advanced-scan allowance for CLI codebase scans.
---

# /api/quota

Server-side allowance for advanced scans started from the `kernscan` Node and Python packages. The account and plan are always resolved on the server; the client can only ask to consume one scan.

**Authentication is required** for every action: `kv_session` cookie or `Authorization: Bearer <token>`.

| Plan | Limit per week |
| --- | --- |
| Free | 2 |
| Essential | 7 |
| Premium | 25 |
| Elite | 50 |

The window is a **sliding 7 days**, stored in the shared `rate_limits` table (in-memory per instance when no database is configured).

## `GET ?action=status`

`action` defaults to `status` for `GET`.

```http
GET /api/quota?action=status
Authorization: Bearer <token>
```

```json
{
  "ok": true,
  "user": { "email": "you@example.com", "name": "Riya Sharma", "plan": "free" },
  "limit": 2,
  "used": 0
}
```

`used` is clamped to `limit`. This request never increments the counter.

## `POST ?action=consume`

`action` defaults to `consume` for `POST`.

```http
POST /api/quota?action=consume
Authorization: Bearer <token>
Content-Type: application/json

{ "kind": "codebase" }
```

`kind` must be `codebase`. On success one scan is deducted and the response includes the updated count:

```json
{ "ok": true, "plan": "free", "limit": 2, "used": 1, "retryMins": 0 }
```

### Allowance exhausted

```http
HTTP/1.1 429
```

```json
{
  "ok": false,
  "error": "Advanced scan limit reached (2 per week on free). Upgrade your plan or try again in 1440 minutes.",
  "code": "DEEP_QUOTA",
  "plan": "free",
  "limit": 2,
  "used": 2,
  "retryMins": 1440
}
```

The counter is not incremented past the limit. `retryMins` is calculated from the start of the oldest scan still inside the 7-day window.

## Buckets

Quota counters are independent:

| Bucket | Used by |
| --- | --- |
| `codebase:<email>` | CLI codebase scans through this endpoint |
| `deep:email:<email>` | Verified Premium/Deep website scans without sign-in |
| `deep:ip:<network>` | Unverified Premium/Deep website scans |

An account's plan is shared, but spending in one bucket does not deduct from the others.

## Errors

| Status | Body | Cause |
| --- | --- | --- |
| `401` | `{ "error": "Sign in first.", "code": "UNAUTHENTICATED" }` | No valid session |
| `400` | `{ "error": "Unknown action.", "code": "UNKNOWN_ACTION" }` | Action other than status/consume |
| `400` | `{ "error": "Malformed request." }` | Invalid JSON body |
| `400` | `{ "error": "Unsupported quota kind.", "code": "BAD_KIND" }` | `kind` is not `codebase` |
| `429` | `{ "error": "...", "code": "DEEP_QUOTA", ... }` | Allowance exhausted |
