---
description: /api/auth — register, password login, email-code login, current account and logout. Used by the website and CLI.
---

# /api/auth

Account endpoints for the website and both CLI packages. Sessions last 30 days and are delivered two ways:

- **Bearer token** in the JSON response (`token`) — used by `kernscan login` and API clients.
- **Cookie** `kv_session=<token>; Max-Age=2592000; Path=/; HttpOnly; Secure; SameSite=Lax` — used by the website.

Passwords are hashed with Argon2id (`m=19456, t=2, p=1`) with a per-user salt. Legacy scrypt hashes are verified and rehashed on the next successful login.

Rate limits (shared through the database when present): registration 10/hour per network; password login 10/15 minutes per account and 40/15 minutes per network; email-code requests 5/hour per address, 10/hour per network and one per 60 seconds per address. Failed login attempts are counted before the password is checked.

## `POST ?action=register`

```json
{ "name": "Riya Sharma", "email": "you@example.com", "password": "correct horse 9" }
```

| Field | Rules |
| --- | --- |
| `name` | 2–60 characters after trimming; no control characters or `<` / `>` |
| `email` | Valid, non-disposable address, normalized to lowercase |
| `password` | 8–128 characters, at least one letter and one number, not a common or repeated pattern, must not contain the email local part |

**Success `200`**

```json
{ "ok": true, "user": { "email": "you@example.com", "name": "Riya Sharma" }, "token": "<session token>" }
```

Also sets the `kv_session` cookie.

**Errors**

| Status | `code` / `field` | Message |
| --- | --- | --- |
| `400` | `field: "name" \| "email" \| "password"` | Specific validation message |
| `409` | `code: "EMAIL_TAKEN"`, `field: "email"` | `An account with this email already exists. Log in instead.` |
| `429` | | `Too many accounts created from this network. ...` |
| `503` | | `Accounts are not available on this deployment yet.` |

## `POST ?action=login`

```json
{ "email": "you@example.com", "password": "correct horse 9" }
```

**Success `200`**

```json
{ "ok": true, "user": { "email": "you@example.com", "name": "Riya Sharma" }, "token": "<session token>" }
```

Also sets the `kv_session` cookie.

**Errors**

| Status | Notes |
| --- | --- |
| `400` | `Enter your password.` (`field: "password"`) or email validation (`field: "email"`) |
| `401` | `Email or password is incorrect.` (`field: "password"`). Unknown emails still run a dummy hash check |
| `429` | Per-network or per-account sign-in throttle, with retry minutes |
| `503` | `Sign-in is not available on this deployment yet.` |

## `POST ?action=request`

Emails a 6-digit sign-in code and sets a `kv_token` cookie (10 minutes). Creates nothing; the account is created on first successful `verify`.

```json
{ "email": "you@example.com" }
```

**Success `200`**: `{ "sent": true, "email": "you@example.com" }`

Limits and errors mirror [`/api/verify`](/api/verify): 5 emails/hour/IP, 60-second cooldown per address, 3/hour/address, `502` if the mail provider fails, `503` when email sign-in is not configured.

## `POST ?action=verify`

```http
POST /api/auth?action=verify
Cookie: kv_token=<code cookie>

{ "email": "you@example.com", "code": "123456" }
```

Validates the code against the signed cookie. On success it creates the user if needed, starts a session, clears `kv_token`, and returns the same body as `login`.

**Errors**: `401` `That code is invalid or has expired.` (`field: "code"`, `locked` when attempts are exhausted).

## `GET ?action=me`

Requires a session (cookie or Bearer).

```json
{
  "user": {
    "email": "you@example.com",
    "name": "Riya Sharma",
    "hasPassword": true,
    "createdAt": "2026-12-01T10:00:00.000Z",
    "plan": { "id": "free", "name": "Free", "deepPerWeek": 2 },
    "scans": [
      { "id": 42, "host": "example.com", "score": 82, "grade": "B", "at": "2026-12-20T09:12:00.000Z" }
    ]
  }
}
```

- `hasPassword: false` means the account was created through an email code and has no password yet.
- `scans` lists up to 10 recent verified scans linked to the account email.
- `401` with `{ "user": null }` when not signed in.
- `503` `{error, code: "NO_DATABASE"}` when the database is unavailable.

## `POST ?action=logout`

Deletes the current session on the server (cookie or Bearer) and clears the cookie.

```json
{ "ok": true }
```

## Unknown actions

Anything else returns `404` `{ "error": "Unknown action." }`. Cross-origin `POST`s are rejected with `403` `{ "error": "Cross-origin requests are not allowed." }`.

There is no password-reset endpoint: use the email-code sign-in to access an account without a password.
