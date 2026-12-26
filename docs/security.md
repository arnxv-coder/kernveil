---
description: How kernscan handles SSRF, credentials, sessions, webhooks, secrets and responsible disclosure.
---

# Security

This page describes the controls in the scanner and the API. It is a summary for users and integrators, not a claim that kernscan is a penetration test or a compliance certification.

## Scanner safety (SSRF)

The website scanner runs from serverless functions that can reach internal networks, so every target is checked before any request is sent.

- Hostnames are normalized and validated: scheme, path, port and userinfo are stripped; only a dotted hostname is accepted. Reserved suffixes such as `.example`, `.test` and `.invalid` are rejected.
- DNS is resolved through public resolvers (Google and Cloudflare DNS-over-HTTPS), and the scan is refused if **any** returned A or AAAA address is non-public.
- Blocked ranges include loopback, private IPv4 and IPv6, link-local, CGNAT, multicast, documentation and reserved ranges, plus IPv4-embedded IPv6 forms: IPv4-mapped, IPv4-compatible, NAT64, 6to4 and Teredo.
- Redirects are not followed blindly. The redirect-chain check lists hops and flags downgrades or off-host destinations without fetching them.
- Requests have short timeouts (HTTP 6 seconds, DNS 4 seconds) and per-depth deadlines. No state-changing requests are sent; only `GET`, `HEAD` and policy probes such as `OPTIONS`/`TRACE`.

**Residual risk:** a DNS-rebinding attack can return a public address to the scanner and a private one to a later fetch. The design reduces this by resolving before scanning and not following arbitrary redirects, but it is not fully eliminated on shared serverless infrastructure. Reports are delivered with this limitation documented.

## Browser and account security

- **Passwords**: Argon2id (`m=19456, t=2, p=1`, 64-byte output, per-user salt). Legacy scrypt hashes are verified once and replaced. Passwords are validated for length and common patterns and never logged.
- **Sessions**: random tokens stored only as SHA-256 hashes in the `sessions` table, with a 30-day expiry. The cookie is `HttpOnly; Secure; SameSite=Lax`. The CLI sends the same token as a Bearer header from a `0600` credentials file.
- **Login throttling**: separate limits per network and per account, with a dummy hash check for unknown emails so timing does not reveal whether an account exists. Email-code sign-in creates accounts on first use.
- **Cross-site request protection**: state-changing `POST` requests from another origin are rejected by an origin check, in addition to SameSite cookies.
- **Email verification gate**: a typed email is not trusted. Full website reports and lead records require a 6-digit code from the address; the signed cookie is HMAC-protected, expires in 10 minutes and locks after 5 wrong attempts.
- **Upload boundaries**: none of the endpoints accept file uploads.

## Payment security

- Razorpay API credentials stay server-side. Checkout returns only the public `key_id`, order id and amount.
- Payment verification loads the order from Razorpay, requires paid status, trusts the plan recorded in the order's notes and requires the amount to cover the plan price.
- The webhook verifies `x-razorpay-signature` (HMAC-SHA256 over the raw body, constant-time compare) and deduplicates by `x-razorpay-event-id`.

## API and infrastructure

- **Content-Security-Policy** on the site restricts scripts, styles, fonts, frames and connections to kernscan's own origin plus Razorpay Checkout and Cloudflare Web Analytics.
- **Headers**: `Strict-Transport-Security` (2 years, includeSubDomains, preload), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- **Secrets** are server-side environment variables. Health checks expose only booleans about whether they are set; email addresses and keys are never returned.
- **Database access** uses parameterized SQL. Access control (sessions, admin secret, quota) is enforced in the API layer; the database does not use row-level security for end users.
- **Rate limits and retries**: shared counters, a circuit breaker for mail and payment providers, idempotency keys for checkout and webhooks, and a job queue with backoff and a bounded retry count.

## What to keep in mind as a user

- Reports and evidence can contain sensitive details about your site even when secrets are masked. Treat report emails and JSON output as confidential.
- API bearer tokens act as your account. Do not commit `~/.kernscan` or `~/.kernscan.json`.
- AI triage (`--ai`) is opt-in. Only finding metadata is sent to the configured provider; source excerpts are never included, and the AI result does not change the score.

## Reporting a vulnerability

Please report suspected vulnerabilities privately rather than testing against accounts or data that are not yours. Contact details and the policy are published in `/.well-known/security.txt` on [kernscan.in](https://kernscan.in/.well-known/security.txt).
