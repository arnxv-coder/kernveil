---
description: Install and use the kernscan npm package (Node 18+), including CLI commands, the programmatic API and AI triage.
---

# Node package (npm)

The `kernscan` package on npm contains the website scanner, codebase scanner and CLI. It has **no runtime dependencies** and is published as ESM.

**Requirements:** Node.js 18 or newer.

## Install

```sh
# run without installing
npx kernscan example.com

# or install globally
npm install -g kernscan

# or add to a project
npm install --save-dev kernscan
```

Published from `packages/kernscan` in the [kernveil repository](https://github.com/arnxv-coder/kernveil). Current version: **0.3.1** ([npm](https://www.npmjs.com/package/kernscan)).

## CLI

```sh
kernscan <domain> [--premium|--deep] [--json] [--ci]
kernscan scan <directory> [standard|premium|deep] [--ai] [--json] [--ci]
kernscan login [email] [password]
kernscan logout
kernscan whoami
```

Examples:

```sh
# website scans (local, no account needed)
npx kernscan example.com
npx kernscan example.com --deep --json

# codebase scans (after kernscan login)
kernscan scan . standard
kernscan scan ./server premium
kernscan scan . deep --ai --json > kernscan-report.json
```

See [Command line](/cli/) for all flags and [Login & quota](/cli/account) for account behaviour.

## Programmatic use

```js
import { scan, codeScan, aiReview } from "kernscan";

// Website scan — depth: "standard" | "premium" | "deep"
const report = await scan("example.com", { depth: "premium" });
console.log(report.score, report.grade);
for (const check of report.checks) {
  console.log(check.rule, check.status, check.summary);
}

// Codebase scan — depth: "standard" | "premium" | "deep"
const result = codeScan("./my-app", { depth: "deep" });
console.log(result.score, result.grade, result.totals.high);

// Optional advisory AI review of a deep report
const review = await aiReview(result, {
  env: process.env, // reads KERNSCAN_AI_* / CLOUDFLARE_* variables
});
console.log(review.coverage, review.batches);
```

Exports include `scan` (default), `scanHost`, `toPreview`, `normalizeHost`, `isBlockedAddress`, `parseAllowHeader`, `readCapped`, `codeScan`, `aiReview`, plus the check ID lists `STANDARD_CHECK_IDS`, `PREMIUM_CHECK_IDS`, `DEEP_CHECK_IDS`, `CODE_TIERS` and `CHECKS`. TypeScript declarations ship in `src/index.d.ts`.

## Account requirement for codebase scans

The CLI checks your weekly allowance **before** scanning by calling:

```http
POST /api/quota?action=consume
Authorization: Bearer <token>
Content-Type: application/json

{ "kind": "codebase" }
```

- Signed-out: exits 1 with a message to run `kernscan login`.
- Over allowance: prints the plan limit and retry time, exits 1 without scanning.
- Allowed: scans locally and reports the updated `used/limit`.
- Token file: `~/.kernscan` (mode `0600`), override the API host with `KERNSCAN_API_URL`.

Programmatic `codeScan()` does not check quota; the CLI does. If your own code calls `codeScan()` directly and you want server-side accounting, call `/api/quota?action=consume` yourself.

## AI triage (`--ai`, deep only)

`--ai` uses either an OpenAI-compatible chat completions endpoint or Cloudflare Workers AI. Only finding metadata is sent; secrets are redacted; findings are batched up to 15 per call and at most 3 calls are made. AI output is advisory and never changes the score or factual findings.

```sh
# OpenAI-compatible provider
KERNSCAN_AI_URL=https://example.com/v1/chat/completions \
KERNSCAN_AI_KEY=sk-... \
KERNSCAN_AI_MODEL=gpt-4o-mini \
kernscan scan . deep --ai

# Cloudflare Workers AI
KERNSCAN_AI_PROVIDER=cloudflare \
CLOUDFLARE_ACCOUNT_ID=<32 hex characters> \
CLOUDFLARE_API_TOKEN=... \
kernscan scan . deep --ai
```

Default Cloudflare model: `@cf/openai/gpt-oss-20b`.

## What's included

- `bin/cli.js` — CLI entry
- `src/engine.js` — website checks and scoring
- `src/codeScan.js` — codebase checks and scoring
- `src/aiReview.js`, `schemas/`, `prompts/`, `evals/` — AI triage and offline evaluation
- `src/auth.js` — login/logout/whoami and quota calls
- `tests/` in the repository — run with `node --test`

## Limits

- Website limitations: no real TLS handshake/cipher inspection; CT logs for certificate expiry; common DKIM selectors only; pattern matching cannot prove the absence of a leak.
- Codebase limits: 5,000 files and 1 MiB per file; dependency audits support npm lockfiles; git history covers up to 300 commits.
- Masking is applied to secrets in output, but treat reports as sensitive.

## Source & license

MIT. Source lives in [`packages/kernscan`](https://github.com/arnxv-coder/kernveil/tree/main/packages/kernscan). The Python port mirrors this package; see [Python package](/cli/python).
