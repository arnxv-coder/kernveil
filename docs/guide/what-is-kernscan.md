# What is kernscan?

kernscan is a security scanner for websites and codebases. It checks the things that most often expose a small team's app — a missing HSTS header, a leaked `.env`, an API key committed years ago, an S3 bucket left public — and explains each finding in plain language with a fix you can act on.

It is a **curated set of checks**, not a penetration test or a compliance certification. Every result tells you what was checked, what was seen, and what could not be determined.

## Two kinds of scans

| | Website scan | Codebase scan |
| --- | --- | --- |
| What it scans | A public domain you are allowed to test | A folder on your own machine |
| Where it runs | On kernscan's servers | Locally in the CLI package |
| Needs an account | No (standard is free) | Yes, for the server-side weekly quota |
| Needs a verified email | For the full report | No — the CLI already knows your account |
| Available in | kernscan.in, CLI, API | Node and Python CLI |
| Tiers | standard, premium, deep | standard, premium, deep |

## What website scans check

Every website scan starts with the **11 standard checks**: HTTPS enforcement, TLS certificate, security headers, SPF, DKIM, DMARC, DNSSEC, CAA, MX routing, `security.txt`, and exposed sensitive files.

Paid tiers add more:

- **Premium** adds CORS policy, cookie security, CSP quality, and an extended list of sensitive paths.
- **Deep** adds HTTP method and stack disclosure, the redirect chain, and scoped subdomain discovery.

The full list, weights and scoring are on the [Checks reference](/checks).

## What codebase scans check

Codebase scans look for secrets and risky patterns in your own repository:

- **Standard** finds credential formats, generic high-entropy assignments, `.env` files, credential configs and gitignore gaps.
- **Premium** adds dangerous code patterns, dependency advisories from lockfiles, and git-tracked secret files.
- **Deep** adds git history, a wide entropy sweep, infrastructure files and Cloudflare Workers configuration.
- **`--ai`** (deep only) asks a configured model to triage findings. It is advisory and never changes the score or removes a finding.

All codebase scanning happens on your machine. See [Codebase scans](/guide/codebase-scans).

## Who it is for

- Developers shipping a site this week who want a fast, honest list of what is exposed.
- Founders who need to know whether a site or repo is safe before launch.
- Agencies and freelancers who scan client sites and want evidence and a fix list to send.
- Anyone who wants to run checks in CI without adding another heavyweight dependency.

## What it is not

- It does not exploit anything it finds. It sends normal HTTP requests and public DNS lookups.
- It does not crawl your JavaScript bundles for every possible endpoint.
- It does not replace a manual review or a professional penetration test.
- It does not give legal or compliance assurance.

## Where to go next

- [How a scan works](/guide/how-it-works) — from entering a domain to a saved report.
- [Plans & limits](/plans) — weekly advanced-scan allowance and pricing.
- [Command line](/cli/) — install the Node or Python package.
- [HTTP API](/api/) — build your own integration.
- [Security & privacy](/security) — how targets and data are handled.
