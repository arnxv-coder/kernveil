# Website scans

A website scan checks a public domain's HTTPS setup, security headers, DNS and email authentication records, and a short list of files that should never be publicly readable.

::: warning Only scan what you are allowed to test
kernscan sends normal HTTP requests and public DNS queries. Only run it against domains you own or have permission to assess.
:::

## On kernscan.in

1. Enter a domain such as `example.com` in the scan form. Scheme and paths are stripped for you.
2. Choose a depth: **Standard**, **Premium**, or **Deep**.
3. Run the scan. Standard is free and needs no account.
4. A report preview appears immediately. To read the full report, get it by email, and save it to your account, verify your email with the 6-digit code.
5. Signed-in accounts can revisit saved scans from the [dashboard](https://kernscan.in/dashboard).

The scan page shows a live progress list, the resulting score and grade, each check's status, the evidence seen, and a fix for anything that failed or warned.

## Depth and allowance

| Depth | Checks | Weekly allowance | What it adds |
| --- | --- | --- | --- |
| Standard | 11 | Free, never counted against the advanced allowance | Core 11 checks |
| Premium | 14 | **1 advanced scan** | CORS policy, cookie security, CSP quality, extended paths |
| Deep | 17 | **1 advanced scan** | Premium plus HTTP methods, redirect chain, subdomain discovery |

Premium and Deep share one advanced allowance per identity per week:

- **Verified email** — allowance of the account's plan: Free 2, Essential 7, Premium 25, Elite 50.
- **No verified email** — allowance of the free plan (2 per week) keyed to your network address.

When the allowance is used up the scan is refused with a message telling you the plan, the limit, and when it resets. See [Plans & limits](/plans).

## From the CLI

Both packages run the same website checks locally — no kernscan account or quota involved for website scans:

```sh
npx kernscan example.com
npx kernscan example.com --premium
npx kernscan example.com --deep
npx kernscan example.com --deep --json
npx kernscan example.com --ci
```

```sh
pip install kernscan
kernscan example.com --deep
```

`--ci` exits with code 1 when any check has status `fail`. `--json` prints the complete raw result for scripting. Note that the **CLI does not email a report or save scans**; it prints the full report to your terminal.

## From the API

`POST /api/scan` with `{ "host": "example.com", "depth": "deep" }` returns a preview (and quota metadata when applicable). To unlock the full report and email delivery, first get a code from [`POST /api/verify`](/api/verify), then repeat the scan with `email` and `code` plus the cookie.

```sh
curl -s https://kernscan.in/api/scan \
  -H 'content-type: application/json' \
  -d '{"host":"example.com","depth":"standard"}'
```

Full request and response details are in [POST /api/scan](/api/scan).

## Scores and grades

Scores run from 0 to 100 and map directly to what failed. Each check has a weight; warnings and failures carry that weight as a penalty while passes carry none.

| Grade | Score |
| --- | --- |
| A | 90–100 |
| B | 75–89 |
| C | 60–74 |
| D | 40–59 |
| F | 0–39 |

A high score is not a certificate. It means the checks that ran found few problems — not that the application is free of vulnerabilities. See the [Checks reference](/checks) for weights and every rule.

## When a scan cannot run

| Situation | Result |
| --- | --- |
| Not a domain / placeholder domain | `400` with a plain-language message |
| Domain has no public DNS records | `200` with `resolvable: false`, no score |
| Domain resolves to a private or reserved address | `400` refused by the SSRF guard |
| Too many scans from your network | `429` with a retry message |
| Four scans already running on the instance | `503` with `Retry-After: 10` |
| A single check timed out or errored | That check is `unknown`, the rest still report |

## Report email verification

The full report is locked behind a one-time code so that email sending and database writes cannot be triggered by anonymous callers.

- Codes are **6 digits**, expire in **10 minutes**, and allow **5 attempts**.
- Sending a code is limited to **5 per network per hour**, **3 per address per hour**, and one send per address per **minute**.
- The address is saved only after a correct code is entered.
- The verification cookie is stateless and signed; no pending record is stored server-side.
