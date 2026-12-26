# Login & quota

The CLI account commands sign you in to [kernscan.in](https://kernscan.in) and enforce the weekly advanced-scan allowance from the server side.

## Sign in

```sh
kernscan login
# Email: you@example.com
# Password: ********
```

or pass both values inline (useful in CI):

```sh
kernscan login you@example.com "your-password"
```

On success the CLI prints:

```text
Signed in as you@example.com (Your Name).
```

The password is checked by `POST /api/auth?action=login`. The returned session token is saved to a file only you can read:

| Package | File | Mode |
| --- | --- | --- |
| Node | `~/.kernscan` | `0600` |
| Python | `~/.kernscan.json` | `0600` |

The CLI signs in with your **password**; it does not use the email-code form of sign-in.

## Check who you are

```sh
kernscan whoami
```

Prints your email, name, plan and this week's advanced-scan usage for the CLI:

```text
Signed in as you@example.com (Your Name)
Plan: free
Advanced scans: 0/2 this week
```

`whoami` calls `GET /api/auth?action=me` and then `GET /api/quota?action=status` with your bearer token.

- If you are not signed in: `Not signed in. Run: kernscan login` and exit code 1.
- If the saved token was revoked (for example you signed out elsewhere or the session was deleted): the server rejects it and the CLI tells you to sign in again.

## Sign out

```sh
kernscan logout
```

The CLI sends `POST /api/auth?action=logout` with your bearer token so the session is deleted on the server, then removes the local credentials file. Even if the server cannot be reached, the local file is removed.

## How quota works

| Plan | Advanced scans per week |
| --- | --- |
| Free | 2 |
| Essential | 7 |
| Premium | 25 |
| Elite | 50 |

- The week is a **sliding 7-day window** per bucket in the shared `rate_limits` table.
- Each **codebase scan** from the CLI consumes one scan from the bucket `codebase:<email>`.
- Website Premium/Deep scans are counted in a separate bucket keyed by `email:<email>` (verified) or `ip:<network>` (unverified).
- The plan and limit are read on the server from your account; the CLI cannot raise its own limit.
- When the allowance is spent, `POST /api/quota?action=consume` returns `429`:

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

The CLI prints the message and exits with code 1 **without scanning**.

## What the CLI sends

All requests go to `https://kernscan.in` unless `KERNSCAN_API_URL` is set.

| Command | Request | Auth |
| --- | --- | --- |
| `login` | `POST /api/auth?action=login` `{email, password}` | none |
| `whoami` | `GET /api/auth?action=me` | Bearer token |
| `whoami` | `GET /api/quota?action=status` | Bearer token |
| codebase scan | `POST /api/quota?action=consume` `{kind: "codebase"}` | Bearer token |
| `logout` | `POST /api/auth?action=logout` | Bearer token |

Example consume request:

```http
POST /api/quota?action=consume
Authorization: Bearer <token>
Content-Type: application/json

{ "kind": "codebase" }
```

Success:

```json
{ "ok": true, "plan": "free", "limit": 2, "used": 1, "retryMins": 0 }
```

Full endpoint details: [Quota API](/api/quota), [Auth API](/api/auth).

## Security notes

- Keep the credentials file private. It is created with mode `0600`; on Windows the file inherits your user profile permissions.
- Prefer `kernscan login` interactively on your own machine; avoid putting passwords in shell history.
- On shared CI runners, pass credentials through secrets and run `kernscan logout` at the end.
- `KERNSCAN_API_URL` is intended for self-hosted or staging deployments. Only point it at an API you trust, because the stored bearer token is sent there.

## Troubleshooting

| Message | Meaning | Fix |
| --- | --- | --- |
| `Not signed in. Run: kernscan login` | No credentials file or no token in it | Run `kernscan login` |
| `Email or password is incorrect.` | Wrong email or password | Check credentials; use password sign-in from the website if needed |
| `Codebase scans need a kernscan account. Run: kernscan login` | Token missing when starting a codebase scan | Run `kernscan login` |
| `Advanced scan limit reached (...)` | Weekly allowance used up | Wait for the reset shown, or upgrade your plan |
| Network error | API unreachable | Check connection or `KERNSCAN_API_URL` |
