---
description: Common questions about kernscan website scans, codebase scans, accounts, quotas and the CLI packages.
---

# FAQ

## Is kernscan a penetration test?

No. It is an automated configuration and exposure check. It looks at public DNS records, TLS certificate data, HTTP headers and files, and in code it uses pattern matching and dependency advisories. It never exploits anything and can miss issues that need manual review. Use the report as a starting point and fix the easy, high-impact items first.

## Do you store my source code?

No. Codebase scans run locally inside the Node or Python CLI. Files are read on your machine. The CLI makes one request to your kernscan account when it starts: "consume one codebase scan from my weekly allowance". That request contains only your bearer token and `{ "kind": "codebase" }`.

If you pass `--ai`, finding metadata (rule, file path, masked evidence and message) is sent to the AI provider you configured, never the full source files. AI triage is off by default.

## Why do you ask for an email code?

Because typing an address proves nothing. A full report is only emailed and saved after a 6-digit code sent to that address is entered. This also prevents someone from unlocking a report or creating a lead with another person's email.

## Where are website scans stored?

Verified reports, leads and scan metadata are stored in the deployment's Postgres database so the dashboard can show recent scans. The full report is emailed to the verified address. Unverified visitors get a preview only. No database is attached in a local checkout, so website scanning works there without saving anything.

## Do website CLI scans use my quota?

No. `kernscan example.com` in the Node or Python package scans locally and needs no login. Only the web app's Premium/Deep scans and CLI **codebase** scans use the weekly allowance.

## What happens when I hit the limit?

The next advanced scan is refused before any work starts. The response tells you the plan, limit, used count and how many minutes until a slot frees up in the sliding 7-day window. You can wait, or upgrade on the pricing page.

## Do Premium and Deep scans use the same allowance?

Yes. Both use the plan's weekly advanced-scan count shown in the table in [Plans & limits](/plans). Standard scans are free.

## How do I log in from the terminal?

```sh
kernscan login
kernscan whoami
```

If you have not published or installed the package yet, use `npx kernscan ...` (Node) or `pip install kernscan` followed by `kernscan ...` or `python -m kernscan ...` (Python). The full command reference is in [Login & quota](/cli/account).

## Where does the CLI store my credentials?

- Node: `~/.kernscan`
- Python: `~/.kernscan.json`

Both files are created with mode `0600`. `kernscan logout` deletes the session on the server and removes the local file. On a shared machine, sign out when you are done.

## Can I point the CLI at another API?

Set `KERNSCAN_API_URL` (for example `https://staging.example.com`). The default is `https://kernscan.in`. Only use an API you control: the CLI sends your stored token there.

## I paid but the plan is still Free. What now?

Payments attach the plan to the email in the Razorpay order. If the dashboard still shows Free after a minute:

1. Reload the dashboard (it reads your plan from the server).
2. Check that the email you use for Razorpay is the one you signed in with.
3. If it still does not update, contact support through [kernscan.in](https://kernscan.in) with your Razorpay payment id.

## I did not receive the sign-in or report email.

Check spam first, then use the contact link on the site. Reports are only sent to verified addresses. Health checks on `/api/health` show whether the mail provider is configured.

## Why does the codebase score look harsh when there is one leaked secret?

One leaked credential is treated as a high-severity finding because it can lead to a full compromise. Rotate the key first, remove it from history, then re-scan. See [Checks](/checks) for the exact scoring.

## Can I use the API from my own app?

Yes. The API is JSON over HTTPS with the same endpoints the website and CLIs use. Read [API reference](/api/) for details including rate limits. Do not call the paid checkout verification to grant plans to users without a real payment; it checks the paid order with Razorpay.
