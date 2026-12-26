---
description: kernscan plans, prices in INR, weekly advanced-scan allowances and how plan limits apply to website and codebase scans.
---

# Plans & limits

kernscan is free to try. Paid plans raise the weekly allowance for advanced scans and are billed monthly in Indian rupees through Razorpay.

| Plan | Price | Advanced scans per week | Website checks | Codebase CLI tiers |
| --- | --- | --- | --- | --- |
| Free | ₹0 | 2 | Standard free; Premium and Deep use the 2 | `standard`, `premium`, `deep` |
| Essential | ₹299 / month | 7 | Standard free; Premium and Deep use the 7 | `standard`, `premium`, `deep` |
| Premium | ₹399 / month | 25 | Standard free; Premium and Deep use the 25 | `standard`, `premium`, `deep` |
| Elite | ₹499 / month | 50 | Standard free; Premium and Deep use the 50 | `standard`, `premium`, `deep` |

Prices are in INR and set in `api/_lib/plans.js`. Razorpay charges the amount in paise (₹299 = `29900`).

## What counts as an advanced scan

- **Website scans**: standard scans are free and never counted. **Premium** and **Deep** scans each use one from the allowance.
- **CLI codebase scans**: each `kernscan scan <directory> ...` run (standard, premium or deep) uses one from the allowance after signing in.
- **CLI website scans**: run locally in the package and do not use the allowance.
- **Preview scans without an email**: still counted when Premium or Deep, keyed by network address.
- A scan that fails before it starts does not use an allowance: invalid domains, invalid email codes, and invalid codebase requests don't reach the quota step. For codebase via HTTP, the CLI asks the server to consume before scanning locally, so a directory error after a successful consume has already spent that scan.

## How the weekly window works

- Counters use a **sliding 7-day window**: each scan expires 7 days after it happened, not at a fixed weekly reset.
- Limits are stored in the shared `rate_limits` table on Postgres, with per-instance memory fallback when no database is attached.
- Buckets are separate for website scans (by verified email or network) and CLI codebase scans (by account email). A plan has the same limit for both pools; spending website scans does not reduce the codebase counter and vice versa.
- The response tells you `remaining` or `used`/`limit`, plus `retryMins` when blocked.

## Plans and accounts

- A plan is attached to an **email address**. Checkout and the Razorpay webhook call `setPlan(email, plan)`.
- The dashboard and CLI read the plan from your account on every request; the client cannot choose its own limit.
- Website scans without an email are treated as Free.
- The CLI never stores the plan locally; it displays what the server reports.

## Upgrades

Use the pricing page on [kernscan.in/pricing](https://kernscan.in/pricing) or open `/checkout?plan=essential`, `/checkout?plan=premium` or `/checkout?plan=elite`. Checkout creates a Razorpay order, opens Razorpay Checkout, then verifies the payment and attaches the plan.

The Razorpay webhook also processes `subscription.charged` (renew/activate), and `subscription.cancelled`, `subscription.completed` or `subscription.halted` to return an account to Free when the subscription carries kernscan's notes.

## Refunds, cancellations and questions

There is no self-serve billing portal in the product yet. For a billing change or question, use the contact options on [kernscan.in](https://kernscan.in).
