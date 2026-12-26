---
title: Quickstart
description: "Scan a website with kernscan in the browser, npm, PyPI or the HTTP API. Unlock the full report with an email code and run your first codebase scan."
---

# Quickstart

Pick the route that fits how you work. Website scans are free, and the free preview shows your score and the first few findings. The full report is sent to an email address you verify with a one-time code.

<div class="ks-meta">
  <span>WEBSITE OR CODEBASE</span>
  <span>NO ACCOUNT FOR A LOCAL CLI WEBSITE SCAN</span>
  <span>CODEBASE SCANS NEED SIGN-IN</span>
</div>

## Scan a website in the browser

1. Open [kernscan.in](https://kernscan.in) and enter a domain such as `example.com`.
2. Choose **Standard**, **Premium** or **Deep**, then select **Check my website**.
3. Standard is free and unlimited. Premium and Deep use your weekly advanced-scan allowance, or the free allowance when you are not signed in.
4. To unlock the full report, enter your email on the result screen. kernscan sends a 6-digit code. Enter it to verify that address and receive the complete report.
5. Signed-in accounts also keep their recent scans in the [dashboard](https://kernscan.in/dashboard).

For the example findings and what each status means, see [Reading a scan](/guide/reading-a-scan).

## Scan from the terminal

The Node and Python packages run website scans locally on your machine: no account is needed and the site response never passes through the kernscan servers. Codebase scans work on a local folder and require a signed-in account.

::: code-group

```bash [Node.js]
# Scan a website (local, free)
npx kernscan example.com

# Deeper checks
npx kernscan example.com --premium
npx kernscan example.com --deep

# Machine-readable output
npx kernscan example.com --deep --json
```

```bash [Python]
# Scan a website (local, free)
pip install kernscan
kernscan example.com
python -m kernscan example.com

# Deeper checks
kernscan example.com --premium
kernscan example.com --deep

# Machine-readable output
kernscan example.com --deep --json
```

:::

Node 18+ or Python 3.10+ is required. See the [CLI overview](/cli/) for every flag, or the dedicated [Node](/cli/node) and [Python](/cli/python) pages.

## Run your first codebase scan

Codebase scans require an account because each scan uses one advanced scan from your weekly allowance. Sign in once, then scan a folder.

::: code-group

```bash [Node.js]
npx kernscan login
npx kernscan scan ./my-app standard
npx kernscan scan ./my-app deep
npx kernscan scan ./my-app deep --ai
```

```bash [Python]
kernscan login
kernscan scan ./my-app standard
kernscan scan ./my-app deep
kernscan scan ./my-app deep --ai
```

:::

`kernscan login` prompts for your email and password and stores a session token in `~/.kernscan` (Node) or `~/.kernscan.json` (Python) with owner-only permissions. Check the session and remaining allowance at any time:

```bash
kernscan whoami
```

```text
Signed in as you@example.com (Your Name)
Plan: free
Advanced scans: 1/2 this week
```

Standard codebase scans cover leaked-credential formats, `.env` files, `.gitignore` gaps and risky config files. Premium adds dangerous code patterns, dependency advisories and tracked secret files. Deep adds git history, a wider entropy sweep, infrastructure files and Cloudflare Workers configuration. The [codebase scans guide](/guide/codebase-scans) explains each tier.

## Call the HTTP API

Every website, CLI account and payment flow uses the same public API. The scan endpoint is open for website scans; advanced tiers are rate-limited and verified accounts get a larger allowance.

::: code-group

```bash [curl]
curl -X POST https://kernscan.in/api/scan \
  -H "content-type: application/json" \
  -d '{"host":"example.com","depth":"standard"}'
```

```js [Node.js]
const res = await fetch("https://kernscan.in/api/scan", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ host: "example.com", depth: "premium" }),
});
const data = await res.json();
console.log(data.preview);
```

```python [Python]
import json, urllib.request

req = urllib.request.Request(
    "https://kernscan.in/api/scan",
    data=json.dumps({"host": "example.com", "depth": "premium"}).encode(),
    headers={"content-type": "application/json"},
)
with urllib.request.urlopen(req) as res:
    data = json.load(res)
print(data["preview"])
```

:::

A standard scan without a verified email returns `{ preview, report: null, gated: true }`. To get the full report in a single call, verify an email first and include the code with the scan. The [scan endpoint reference](/api/scan) and [verify endpoint](/api/verify) cover the exact flow.

## Next steps

- [Reading a scan](/guide/reading-a-scan): understand the score, statuses and evidence.
- [AI triage](/guide/ai-triage): opt in to an advisory review of codebase findings.
- [CI and automation](/guide/ci-and-automation): use exit codes and JSON in pipelines.
- [Account and quota](/cli/account): how sign-in, tokens and the weekly allowance work.
- [Troubleshooting](/guide/troubleshooting): fixes for common errors.
