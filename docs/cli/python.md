---
description: Install and use the kernscan Python package (Python 3.10+), including CLI commands, the library API and AI triage.
---

# Python package (PyPI)

The `kernscan` package on PyPI is the Python port of the Node package. It has **no third-party dependencies** and mirrors the same check ids, tiers and CLI commands.

**Requirements:** Python 3.10 or newer.

## Install

```sh
pip install kernscan
```

Published from `packages/kernscan-python` in the [kernveil repository](https://github.com/arnxv-coder/kernveil). Current version: **0.3.1** ([PyPI](https://pypi.org/project/kernscan/)).

::: tip PyPI upload note
This page is part of the repository's own docs. Check the PyPI project page link above to confirm the published release is available in your region or Python version.
:::

Run the CLI as `kernscan ...` or `python -m kernscan ...`.

## CLI

```sh
kernscan <domain> [--premium|--deep] [--json] [--ci]
kernscan scan <directory> [standard|premium|deep] [--ai] [--json] [--ci]
kernscan login [email] [password]
kernscan logout
kernscan whoami
python -m kernscan whoami
```

Examples:

```sh
# website scan (local, no account needed)
kernscan example.com --deep --json

# codebase scan (after kernscan login)
kernscan scan . standard
kernscan scan ./my-app premium
kernscan scan . deep --ai --json > kernscan-report.json
```

Login prompts for the missing email and reads the password with hidden input (`getpass`). The token is stored at `~/.kernscan.json` with mode `0600`. Override the API host with `KERNSCAN_API_URL`.

See [Command line](/cli/) for all flags and [Login & quota](/cli/account) for account behaviour.

## Library use

```python
from kernscan import scan, code_scan, ai_review, ai_configured

# Website scan — depth: "standard" | "premium" | "deep"
report = scan("example.com", depth="premium")
print(report["score"], report["grade"])
for check in report["checks"]:
    print(check["rule"], check["status"], check["summary"])

# Codebase scan — depth: "standard" | "premium" | "deep"
result = code_scan("./my-app", depth="deep")
print(result["score"], result["grade"], result["totals"]["high"])

# Optional advisory AI review of a deep report
if ai_configured():
    review = ai_review(result)
    print(review["coverage"])
```

Top-level exports: `scan`, `to_preview`, `normalize_host`, `is_blocked_address`, `CHECKS`, `code_scan`, `CODE_TIERS`, `ai_review`, `ai_configured`, `__version__`.

Submodules:

- `kernscan.web_scan` — website checks
- `kernscan.code_scan` — codebase checks
- `kernscan.ai` — AI triage provider config and review
- `kernscan.auth` — CLI account sessions and quota
- `kernscan.cli` — command line entry point

## Account requirement for codebase scans

The CLI calls `POST /api/quota?action=consume` with `{"kind": "codebase"}` and your bearer token before scanning.

- Signed out: exits 1 with a message to run `kernscan login`.
- Over allowance: prints the plan limit and retry time, exits 1 without scanning.
- Allowed: scans the directory locally and reports the updated `used/limit`.

Programmatic `code_scan()` does not check quota; the CLI does.

## AI triage (`--ai`, deep only)

Provide either an OpenAI-compatible chat completions provider:

```sh
KERNSCAN_AI_URL=https://example.com/v1/chat/completions
KERNSCAN_AI_KEY=sk-...
KERNSCAN_AI_MODEL=gpt-4o-mini
kernscan scan . deep --ai
```

or Cloudflare Workers AI:

```sh
KERNSCAN_AI_PROVIDER=cloudflare
CLOUDFLARE_ACCOUNT_ID=<32 hex characters>
CLOUDFLARE_API_TOKEN=...
kernscan scan . deep --ai
```

Default Cloudflare model: `@cf/openai/gpt-oss-20b`. Only finding metadata is sent, secrets are redacted, batches are capped at 15 findings per call and at most 3 calls. AI output is advisory and never changes the score or factual findings.

## Differences from the Node package

| | Node | Python |
| --- | --- | --- |
| Credentials file | `~/.kernscan` | `~/.kernscan.json` |
| Password prompt | terminal line input | hidden `getpass` input |
| Module entry | n/a | `python -m kernscan` |
| Minimum runtime | Node.js 18 | Python 3.10 |
| Package registry | npm | PyPI |

Everything else — check ids, scoring, tiers, flags, environment variables and output structure — is kept in parity by the repository's scanner sync script.

## Limits

- Website: no real TLS handshake/cipher inspection, CT logs for certificate expiry, common DKIM selectors only, pattern matching cannot prove the absence of a leak.
- Codebase: 5,000 files and 1 MiB per file, npm lockfiles for dependency audits, up to 300 commits of git history.
- Reports mask secrets but are still sensitive.

## Source & license

MIT. Source lives in [`packages/kernscan-python`](https://github.com/arnxv-coder/kernveil/tree/main/packages/kernscan-python). See also the [Node package](/cli/node).
