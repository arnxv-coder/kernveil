---
description: Changes to the kernscan site, CLI packages and API.
---

# Changelog

## 2026-12-26

### Documentation

- Launched these documentation pages (VitePress) covering guides, CLI packages, the HTTP API and reference material.

### CLI packages — 0.3.1 (npm and PyPI)

- Added `kernscan login`, `kernscan logout` and `kernscan whoami` to both packages.
- Sign-in uses a Bearer session token stored in a `0600` credentials file (`~/.kernscan` for Node, `~/.kernscan.json` for Python).
- Every CLI codebase scan now consumes one advanced scan from the server-side weekly allowance through `POST /api/quota?action=consume` before scanning. If the limit is reached, the CLI prints the limit and retry time and exits with code 1 without scanning.
- `whoami` shows the signed-in account, plan and `used/limit` this week.
- Added the Python module entry `python -m kernscan`.
- Python requests send a `kernscan-python` User-Agent so they are not blocked by the edge's browser-integrity rule.
- Node CLI shows the remaining weekly count after a codebase scan; `--json` output embeds the optional AI review as `aiReview` (Node) or `ai` (Python).

### Website and dashboard

- Hero now shows terminal install/scan commands for Node (`npx kernscan example.com`) and Python (`pip install kernscan && kernscan example.com`) with copy buttons.
- Dashboard shows the weekly advanced-scan meter for the signed-in plan and clearer error handling with a retry action.
- Explicit scroll restoration on back/forward navigation; focus returns to the invoking control after an action dialog closes.
- Bumped both packages to 0.3.1 and tightened CSS contrast on light surfaces.

### API and backend

- Added `/api/quota` (`status` and `consume`) for the CLI packages.
- `/api/auth` `register`, `login` and `verify` now return a Bearer `token` alongside the session cookie; sessions accept either a cookie or `Authorization: Bearer`.
- Scheduled jobs endpoint `/api/jobs` drains the queue with a concurrent-safe claim lock (`FOR UPDATE SKIP LOCKED`), retry backoff and up to 3 attempts.
- Health endpoint `/api/health` now includes `latency` and `latency24h`, plus booleans for checkout, webhook, jobs and Redis configuration.
- Added shared caching for standard previews, a circuit breaker for mail and payment calls, idempotency for checkout and webhooks, and outbound timeouts on provider requests.
- Webhook supports `payment.captured`, `order.paid` and `subscription.*` events, including cancellation to Free.
- Every store export ensures the database schema exists, so a partially migrated database recovers on first use.
- Store read paths retry transient connection failures with backoff.
- Added an index on `lower(email)` for lead lookups and a `schema_migrations` table used as a version marker.

### Security

- Passwords moved to Argon2id with legacy scrypt hashes upgraded on next login.
- Content-Security-Policy updated for Razorpay Checkout and Cloudflare Web Analytics.
- HTTPS redirect enforced for `kernscan.in`.
- Added CI and a dependency update configuration; added backup and rollback workflows.

## Earlier

- **0.3.0** — initial npm publication of the `kernscan` CLI package; added login/logout/whoami, codebase scans, website scans and optional AI triage.
- **0.2.0** — website scanner tiers, deep checks (HTTP methods, redirect chain, subdomains) and package sync between Node and Python.
