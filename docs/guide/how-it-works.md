---
description: Follow a kernscan website scan from target validation to a saved report.
---

# How a scan works

<div class="ks-meta"><span>WEBSITE SCANS</span><span>API + kernscan.in</span><span>Standard, Premium, Deep</span></div>

This page describes a **website scan** as handled by `POST /api/scan`. Codebase scans run locally in the CLI; see [Codebase scans](/guide/codebase-scans).

## 1. Target validation

The host is normalised before anything runs: scheme, path, port and user information are stripped, and the remaining hostname is lowercased and validated. Placeholder domains like `.example`, `.test` and `.invalid` are rejected with a 400.

Names that look like domains but have no public DNS records return a friendly `resolvable: false` response with no score rather than a failed scan.

## 2. SSRF guard and public DNS check

Before contacting the target, kernscan resolves its A and AAAA records using public DNS-over-HTTPS resolvers. **If any resolved address is private, loopback, link-local, carrier-grade NAT, multicast, reserved, documentation-only, or one of the cloud metadata addresses, the scan is refused.** This also covers IPv4-embedded IPv6 forms such as IPv4-mapped, NAT64, 6to4 and Teredo addresses.

The same guard applies to subdomain checks: a discovered name is only probed if it resolves to public addresses.

::: tip DNS rebinding
The guard resolves the host before the scan and then scans by hostname. A hostile DNS server could change the answer in between (a DNS-rebinding race). This is a known residual risk of any scanner that uses hostnames; kernscan does not treat arbitrary hostile domains as trusted input.
:::

## 3. Checks run

The scan depth decides the check set:

| Depth | Checks | What is added |
| --- | --- | --- |
| `standard` | 11 | Core HTTPS, headers, email DNS, DNS integrity, `security.txt`, exposed files |
| `premium` | 14 | CORS policy, cookie security, CSP quality, extended sensitive paths |
| `deep` | 17 | HTTP methods, redirect chain, scoped subdomains |

Checks run concurrently within an overall deadline: **9 seconds** for standard, **16 seconds** for premium and **22 seconds** for deep. Individual HTTP requests time out after **6 seconds**; DNS queries after **4 seconds**. A check that cannot finish reports `unknown` instead of pretending to pass or fail.

Requests use an honest scanner user agent:

```http
User-Agent: kernscan-Scanner/1.0 (+https://kernscan.in)
```

## 4. Scoring

Each check has a weight. Passing checks carry no penalty; failures and warnings carry their check's weight. The website score is:

```text
maxWeight = 100 + sum(all check weights)
penalty   = sum(weights of checks that are warn or fail)
score     = max(0, round(100 - penalty / maxWeight * 100))
```

Grades: **A ≥ 90**, **B ≥ 75**, **C ≥ 60**, **D ≥ 40**, **F < 40**. The [Checks reference](/checks) lists every rule and its weight.

## 5. Gated preview versus full report

A scan response always includes a preview with the score, grade and per-check summaries. The detailed report (evidence and fix steps) and saved scan record are attached to a verified email:

1. `POST /api/verify` with your email sends a 6-digit code and sets a short-lived signed cookie.
2. `POST /api/scan` with the code and cookie unlocks the full report.
3. The report is emailed to the verified address and the scan is saved to your account.

Why the gate? It stops anonymous callers from using the scanner to send report emails to arbitrary addresses or fill the database with junk rows. The email address is only stored after a valid code is entered. See [POST /api/verify](/api/verify).

> The standard preview is cached for **120 seconds** for unverified standard scans, so repeats are cheap. Premium and deep scans are never served from that preview cache.

## 6. Rate limits and capacity

| Limit | Default |
| --- | --- |
| Scans per network per hour (standard) | 30 (`SCAN_RATE_MAX`) |
| Premium scans per network per hour | `max(4, floor(limit / 2))` |
| Deep scans per network per hour | `max(4, floor(limit / 3))` |
| Verified full reports per email per hour | 6 (`SCAN_EMAIL_RATE_MAX`) |
| Concurrent scans per server instance | 4 (`SCAN_MAX_IN_FLIGHT`) |
| Premium/Deep scans per identity per week | Plan allowance: 2 / 7 / 25 / 50 |

When 4 scans are already running on an instance, an extra request gets `503` with `Retry-After: 10`. See [Plans & limits](/plans).

## 7. Saving and alerts

When a full report is verified, kernscan saves the scan, records the lead, emails the report, and queues notifications in the background. If the email provider fails, delivery is retried through the jobs queue rather than lost.

- **Saved scans** are visible on your [dashboard](https://kernscan.in/dashboard).
- **Lead alerts** notify the operator of the site.
- **Report retries** are queued when the provider is temporarily unavailable.
