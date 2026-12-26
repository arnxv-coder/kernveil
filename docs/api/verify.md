---
description: POST /api/verify — email a 6-digit code that unlocks a full website report.
---

# POST /api/verify

Emails a 6-digit verification code and sets a signed, expiring `kv_token` cookie. Sending the code and cookie back with [`POST /api/scan`](/api/scan) unlocks the full report and saves the scan to your account email.

Nothing is stored server-side for the code itself: the cookie is an HMAC-signed token containing a hash of the code, the address, an expiry and an attempt counter.

## Request

```http
POST /api/verify
Content-Type: application/json

{ "email": "you@example.com" }
```

| Field | Type | Notes |
| --- | --- | --- |
| `email` | string | Required. Disposable domains and malformed addresses are rejected |
| `website` | string | Honeypot; non-empty is rejected |

## Success

```http
HTTP/1.1 200 OK
Set-Cookie: kv_token=<signed token>; Max-Age=600; Path=/; HttpOnly; Secure; SameSite=Lax
Cache-Control: no-store

{ "sent": true, "email": "you@example.com" }
```

- Code length: 6 digits, valid for **10 minutes**.
- Email subject: `<code> is your kernscan verification code`.
- Up to **5 wrong attempts** lock the token; request a new code to continue.

## Rate limits

| Key | Limit | Response |
| --- | --- | --- |
| Client IP | 5 sends / hour | `429` `Too many verification emails from this network. Try again in N minute(s).` |
| Address cooldown | 60 seconds | `429` `A code was just sent to that address. Try again in N second(s).` |
| Address | 3 sends / hour | `429` `We already sent several codes to that address. Try again in N minute(s), or use a different address.` |

The hourly limits use the shared database when configured.

## Errors

| Status | Body | Cause |
| --- | --- | --- |
| `400` | `{error, field: "email"}` | Email failed validation |
| `400` | `{error: "Malformed request."}` | Invalid JSON or honeypot filled |
| `405` | `{error: "Use POST."}` | Any other method |
| `429` | `{error}` | One of the limits above |
| `502` | `{error: "We could not send that code. Please try again in a moment.", code: "SEND_FAILED"}` | Mail provider failure |
| `503` | `{error: "Email verification is not switched on yet.", code: "NO_PROVIDER"}` | No mail provider configured |
