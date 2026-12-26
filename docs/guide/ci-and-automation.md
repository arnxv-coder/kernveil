---
title: CI and automation
description: "Use kernscan in pipelines: --ci exit codes, --json output, GitHub Actions examples for website and codebase scans, and honest notes about quotas and rate limits."
---

# CI and automation

You can run kernscan in a pipeline with the CLI's `--ci` flag or call the HTTP API from any language. This page shows safe defaults for both.

<div class="ks-meta">
  <span>FAIL THE BUILD ON REAL FINDINGS</span>
  <span>WARNINGS DO NOT BREAK CI</span>
  <span>PIPELINES USE THE SAME QUOTA</span>
</div>

## Exit codes with `--ci`

Without `--ci`, a completed scan exits 0 even when it finds problems; read the text or JSON to decide what to do. With `--ci`, the CLI exits non-zero on the conditions below.

| Command | Exit 1 when | Notes |
| --- | --- | --- |
| `kernscan example.com --ci` | Any website check has status `fail` | Warnings and `unknown` do not fail the build. Local, free, no account. |
| `kernscan example.com --premium --ci` or `--deep` | Any check has status `fail` | Website CLI scans still run locally with no account or quota. |
| `kernscan scan . <tier> --ci` | Any **high**-severity finding exists, or coverage is incomplete | Medium and low findings do not fail the build. Uses one advanced scan from your plan. |

Invalid input, network failures, being signed out or hitting the quota also exit non-zero with a message. Always treat any non-zero exit as a failed run, and use `--json` to tell policy failures apart from operational errors.

## Machine-readable output

Add `--json` for the complete raw result on stdout. Keep normal logs out of stdout so the JSON stays parseable.

```bash
# Website scan, fail on any failed check, save the report
npx kernscan example.com --deep --ci --json > website-report.json

# Codebase scan, fail on high findings or incomplete coverage
npx kernscan scan . deep --ci --json > kernscan-report.json
```

Both packages expose the same top-level fields (`score`, `grade`, `totals`, per-check results, and `coverage` for codebase scans). Differences to remember:

- With `--ai`, Node adds `aiReview`; Python adds `ai`.
- `coverage.complete` is false when the file count or per-file size limit truncated a codebase scan. `--ci` treats that as a failure for codebases.
- Codebase secrets are already masked in the output. Still treat reports as sensitive artifacts.

A short Node.js check of a codebase report:

```js
import { readFileSync } from "node:fs";
const report = JSON.parse(readFileSync("kernscan-report.json", "utf8"));
console.log(`Score ${report.score} (${report.grade})`);
console.log(`High ${report.totals.high} · Medium ${report.totals.medium} · Low ${report.totals.low}`);
console.log(`Coverage complete: ${report.coverage.complete}`);
```

## GitHub Actions: website scan

Website CLI scans are local and need no secrets. This workflow runs on pull requests, on demand and weekly.

```yaml
name: website security scan

on:
  pull_request:
  workflow_dispatch:
  schedule:
    - cron: "0 6 * * 1"

jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - name: Scan the public site
        run: npx --yes kernscan example.com --deep --ci
```

Change `example.com` to the domain you own. Only scan domains you are authorised to test.

## GitHub Actions: codebase scan

A codebase scan needs a signed-in account and consumes one advanced scan from the plan's weekly allowance on each run. Store the account email and password as repository secrets and sign out at the end, especially on shared or self-hosted runners.

```yaml
name: codebase security scan

on:
  pull_request:
  workflow_dispatch:

jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0 # deep tier reads git history

      - uses: actions/setup-node@v4
        with:
          node-version: 22

      - name: Sign in
        env:
          KERNSCAN_EMAIL: ${{ secrets.KERNSCAN_EMAIL }}
          KERNSCAN_PASSWORD: ${{ secrets.KERNSCAN_PASSWORD }}
        run: npx --yes kernscan login "$KERNSCAN_EMAIL" "$KERNSCAN_PASSWORD"

      - name: Scan the repository
        id: scan
        shell: bash
        run: |
          set +e
          npx --yes kernscan scan . deep --ci --json > kernscan-report.json
          status=$?
          echo "status=$status" >> "$GITHUB_OUTPUT"
          exit 0

      - name: Sign out
        if: always()
        run: npx --yes kernscan logout

      - name: Upload report
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: kernscan-report
          path: kernscan-report.json
          retention-days: 14

      - name: Enforce result
        if: steps.scan.outputs.status != '0'
        run: exit 1
```

Notes:

- `fetch-depth: 0` checks out full history so the deep tier's git-history checks see commits. The scanner inspects up to 300 recent commits.
- A `standard` scan needs no git history and uses the same one advanced scan. Deep is recommended on a schedule rather than on every push if your allowance is small.
- Secrets in pull requests from forks are not available, so the job will fail to sign in there. Run on `push` to protected branches or `workflow_dispatch` if you use forks.
- The Windows PowerShell equivalent uses the same commands (`npx kernscan ...`). The login token lives in `~/.kernscan` (Node) or `~/.kernscan.json` (Python) with owner-only permissions.

## Python in CI

The Python package works the same way. Install it with `pip install kernscan`, then run `kernscan scan . deep --ci --json`. Set `KERNSCAN_AI_*` or `CLOUDFLARE_*` secrets as environment variables if you use `--ai`. The review is embedded under the `ai` key.

## Calling the HTTP API from a pipeline

For website scans from another language, post to `https://kernscan.in/api/scan`. Remember:

- Standard scans are free but rate-limited per IP (default 30 per hour). Advanced tiers get a smaller per-IP allowance. See [rate limits](/guide/how-it-works#rate-limits).
- The endpoint returns a preview, not a full emailed report. Full reports are sent after email verification; there is no direct JSON full-report response for arbitrary addresses.
- Respect `429` and the `Retry-After` header; do not retry in a tight loop.
- Use `https://kernscan.in/api/vitals` only for real user metrics, not CI health checks. For uptime, call `/api/health`.

## Keeping builds reliable

- Start in report-only mode with `--json` and inspect the first runs before enabling `--ci`.
- Prefer scheduled deep scans for history and infrastructure checks, and fast standard scans on every push.
- Pin your Node/Python version and keep the CLI up to date: `npx kernscan@latest ...` or `pip install --upgrade kernscan`.
- Add `.kernscanignore` for generated files, fixtures and vendored code that would otherwise add noise. Inline `kernscan-ignore` comments work too.

See the [CLI overview](/cli/) for every flag and the [codebase scans guide](/guide/codebase-scans) for what each tier covers.
