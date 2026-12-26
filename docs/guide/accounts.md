# Accounts & sign-in

A kernscan account holds your plan and your weekly advanced-scan allowance. You need one for the CLI codebase scans, for the dashboard, and to keep your plan across visits.

## Creating an account

There are two ways to sign in on [kernscan.in](https://kernscan.in):

1. **Email + password** — sign up with your name, email and a password. Passwords must be at least 8 characters and contain letters and numbers; common passwords are rejected.
2. **Email code** — enter your email and receive a 6-digit code. If no account exists for that address, one is created when you enter the code.

Either way you get a session that lasts **30 days** in the browser. You can sign out any time from the account menu.

::: info Email delivery
Sign-in codes and report codes are sent through kernscan's configured mail provider (Brevo or Resend). If the deployment has no mail provider configured, email-code sign-in and email verification return a clear "not switched on yet" message instead of failing silently.
:::

## Sessions and tokens

kernscan uses two equivalent credentials:

- **Browser session cookie** — `kv_session`, `HttpOnly`, `Secure`, `SameSite=Lax`, valid for 30 days. It is set by register, login, and email-code verification.
- **Bearer token** — the same session token returned in the JSON response from `POST /api/auth?action=login|register|verify` as `token`. Send it as `Authorization: Bearer <token>` for the API and the CLIs.

Only a hash of each session token is stored in the database. Signing out deletes the session on the server, which invalidates both the cookie and the bearer token.

## Account plans

Every account is on a plan:

| Plan | Price | Weekly advanced scans |
| --- | --- | --- |
| Free | ₹0 | 2 |
| Essential | ₹299 / month | 7 |
| Premium | ₹399 / month | 25 |
| Elite | ₹499 / month | 50 |

Plans attach to the account's email address after a successful payment; see [Plans & limits](/plans) and [Checkout API](/api/checkout). Upgrades and renewals are processed by Razorpay and applied through a signed webhook.

## Signing in from the CLI

The Node and Python packages keep a sign-in token in a file readable only by you:

- Node: `~/.kernscan`
- Python: `~/.kernscan.json`

```sh
# prompts for your email and password
kernscan login

Both CLIs accept email and password inline, or prompt for any missing value:

```sh
kernscan login you@example.com "your password"
kernscan whoami
kernscan logout
```

- The CLI signs in with your account password. It does not use the email-code flow.
- `whoami` prints your email, name, plan, and `used/limit` advanced scans this week.
- The token is sent as `Authorization: Bearer` to `https://kernscan.in` (override with `KERNSCAN_API_URL`).
- The token stays valid until you sign out or the server-side session is deleted.

See [Login & quota](/cli/account) for the full behaviour.

## The dashboard

When signed in, [kernscan.in/dashboard](https://kernscan.in/dashboard) shows:

- your plan and a meter of advanced scans used this week;
- up to 10 recent saved scans with score and grade;
- links to run a scan or manage your plan.

If the account server is unreachable, the page says so and offers a retry instead of looking like you were signed out.

## Deleting an account

Account deletion is not self-service yet. Contact the operator of [kernscan.in](https://kernscan.in) from the email address on the account and it will be removed.
