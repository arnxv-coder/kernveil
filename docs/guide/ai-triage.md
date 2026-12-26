---
title: AI triage (optional)
description: "Add an advisory AI review to deep codebase scans. Only finding metadata is sent, secrets are redacted, and the deterministic score is never changed."
---

# AI triage

`--ai` adds a second-opinion review to a **deep** codebase scan. It is optional, off by default, and clearly separated from the deterministic result.

<div class="ks-meta">
  <span>DEEP CODEBASE SCANS ONLY</span>
  <span>ADVISORY, NEVER CHANGES SCORE</span>
  <span>NO SOURCE EXCERPTS SENT</span>
</div>

## What gets sent

The scanner first produces its normal deterministic report. The AI review then receives only finding metadata:

- The rule id, severity, file path and line, and the scanner's message.
- A short, redacted evidence string when available.
- Finding counts and coverage notes needed to understand the batch.

It does not receive your source files, repository contents, environment variable values or full secrets. Recognised credential material is redacted before any text leaves the process and again on the response. Full file excerpts are not included by default.

Even with that care, treat the review as you would any third-party API call: confirming your provider's data handling is your responsibility.

## Enable it

AI review needs a provider configured through environment variables. It supports any OpenAI-compatible chat completions endpoint, and Cloudflare Workers AI.

::: code-group

```bash [OpenAI-compatible]
export KERNSCAN_AI_URL="https://api.openai.com/v1/chat/completions"
export KERNSCAN_AI_KEY="sk-..."
export KERNSCAN_AI_MODEL="gpt-4o-mini"

npx kernscan scan ./my-app deep --ai
```

```bash [Cloudflare Workers AI]
export KERNSCAN_AI_PROVIDER="cloudflare"
export CLOUDFLARE_ACCOUNT_ID="<32 hex characters>"
export CLOUDFLARE_API_TOKEN="<token with Workers AI access>"

npx kernscan scan ./my-app deep --ai
```

```powershell [Windows PowerShell]
$env:KERNSCAN_AI_PROVIDER = "cloudflare"
$env:CLOUDFLARE_ACCOUNT_ID = "<32 hex characters>"
$env:CLOUDFLARE_API_TOKEN = "<token>"

kernscan scan .\my-app deep --ai
```

:::

For the Cloudflare provider, the default model is `@cf/openai/gpt-oss-20b`. Set `KERNSCAN_AI_MODEL` to use another Cloudflare model. `CLOUDFLARE_ACCOUNT_ID` must be the 32-character account id, not the account name.

The same variables work for the Node and Python packages. In Python, the review appears under the `ai` key in `--json` output; in Node, it appears under `aiReview`.

::: warning Costs and third parties
Calls go directly from your machine to the provider you configure. Your provider may bill you for tokens. kernscan does not proxy or store these requests. If AI is not configured, the --ai flag reports that it is off and the deterministic scan still completes.
:::

## What the review returns

The review is bounded: findings are batched at up to 15 per call and at most 3 calls are made per scan. Each batch is validated against a fixed schema before it is shown. The review includes:

- `summary`: a short overview, priority order and limitations.
- `reviews`: per-finding notes with a reference back to the scanner's finding.
- `coverage`: how many findings were sent and reviewed, including any omitted by the cap.
- `skipped` and `batches`: batch-level status if a call failed validation or the provider was unavailable.

If a batch fails, the rest of the deterministic report is unaffected. Findings omitted by the 3-call cap must be disclosed in the review's limitations.

## How to use it

1. Run the deep scan without `--ai` first. Fix anything with a clear deterministic `fail`, especially leaked secrets.
2. Add `--ai` when you want help separating real attack paths from noise, or drafting a remediation order for a team.
3. Treat every AI suggestion as advice, not proof. Confirm a finding in the code or Cloudflare dashboard before acting.
4. Do not rely on AI text as the only reason to rotate or ignore a credential. If a deterministic check says a secret is live, rotate it.

The [codebase scans guide](/guide/codebase-scans) covers the deterministic tiers, and [CLI reference](/cli/) lists every flag.
