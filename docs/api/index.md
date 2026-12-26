---
description: HTTP API reference for kernscan.in — scanning, email verification, accounts, CLI quota, checkout, webhooks and health.
---

# API reference

The kernscan API is a set of JSON endpoints on **`https://kernscan.in`**, implemented as Vercel serverless functions in `api/`. The website and both CLI packages use the same endpoints.

## Conventions

| Field | Value |
| --- | --- |
| Base URL | `https://kernscan.in` |
| Content type | `application/json` |
| Auth | `kv_session` cookie (website) or `Authorization: Bearer <token>` (CLI) |
| CORS | None. State-changing `POST` requests from another origin are rejected with `403` |
| Error shape | `{ "error": "Message", "field": "optional", "code": "OPTIONAL" }` |

Most endpoints are `POST`-only and answer other methods with `405` and an `Allow` header. JSON bodies over the platform limit, or invalid JSON, return `400` `{ "error": "Malformed request." }`.

## Endpoints

| Endpoint | Methods | Purpose |
| --- | --- | --- |
| [`/api/scan`](/api/scan) | `POST` | Run a website scan |
| [`/api/verify`](/api/verify) | `POST` | Email a code that unlocks a full report |
| [`/api/auth`](/api/auth) | `GET`, `POST` | Register, password login, email-code login, account, logout |
| [`/api/quota`](/api/quota) | `GET`, `POST` | Weekly advanced-scan allowance for CLI codebase scans |
| [`/api/checkout`](/api/checkout) | `POST` | Create a Razorpay order and verify payment |
| [`/api/webhook`](/api/webhook) | `POST` | Razorpay payment and subscription events (`/api/razorpay-webhook` is the canonical server route) |
| [`/api/health`](/api/health) | `GET` | Liveness, configuration booleans, latency |
| `/api/vitals` | `POST` | Web-vitals beacon used by the site (always `204`) |

## Authentication

A session is created by `login`, `register` or email-code `verify` and lasts **30 days**. The response contains a bearer `token`, and the website also receives the same session in an `HttpOnly; Secure; SameSite=Lax` cookie named `kv_session`.

Send **either**:

```http
Authorization: Bearer <token>
```

or the cookie from a same-origin browser request. Endpoints that need an account answer `401` when neither is present or the session has expired or been logged out.

## Response headers

- `Cache-Control: no-store` on account, checkout, webhook and health responses.
- `Retry-After` on rate-limited responses where a wait time is known.
- `x-request-id` on instrumented endpoints for log correlation.

## Errors

See [Errors & rate limits](/api/errors) for status codes, error codes and the full rate-limit table.
