# Codebase scans

A codebase scan looks through a directory on your machine for secrets, risky patterns and configuration mistakes before they ship. It runs **locally** in the Node or Python CLI package — the only network calls are the quota check and, if you opt in, AI triage of finding metadata.

## Running a scan

```sh
# Node (no install needed)
npx kernscan scan ./my-app standard
npx kernscan scan ./my-app premium
npx kernscan scan ./my-app deep --ai --json

# Python
pip install kernscan
kernscan scan ./my-app deep
```

Codebase scans need a signed-in kernscan account and consume **one advanced scan** from your weekly allowance before scanning starts. If the allowance is used up, the CLI exits with code 1 and does not scan.

## Tiers

| Tier | What it checks |
| --- | --- |
| `standard` | Credential formats (`private key` blocks, AWS access keys, GitHub tokens, Google API keys, Stripe live keys, Slack tokens, OpenAI and Anthropic keys), generic high-entropy secret assignments, `.env*` files and gitignore coverage, credential config files (`.npmrc`, `.netrc`, SSH keys, Postgres service files), gitignore gaps |
| `premium` | Everything in standard, plus dangerous code patterns, dependency advisories from lockfiles, and git-tracked secret files |
| `deep` | Everything in premium, plus git history (up to 300 recent commits), a base64-aware entropy sweep, infrastructure files, and Cloudflare Workers configuration |

### Premium code patterns

Examples of what the pattern checks look for: `eval`, `new Function`, disabled TLS verification, SQL built by string concatenation, shell commands built from strings, weak hashes (MD5/SHA-1), `Math.random` for security values, open CORS, `dangerouslySetInnerHTML`, request-driven redirects, unsafe deserialization, JWTs decoded without verification, weak ciphers/ECB mode, static IVs, path traversal, prototype pollution, credentials in URLs, debug modes, and secrets written to logs.

### Dependency advisories

- **Premium** audits runtime dependencies from lockfiles.
- **Deep** audits all dependencies.
- npm lockfiles are supported. Other ecosystems report `unknown` rather than a guessed pass.

### Pinned requirements, duplicate versions and wasteful polling (Premium)

- **Premium** also requires `requirements.txt` entries to be pinned (`pkg==1.2.3`).
- **Premium** reports duplicate version copies (`_backup`, `_old`, `_v1`/`_v2` filenames).
- **Premium** reports `setInterval` usage in scanned source files.

### Git history and infrastructure (Deep)

- Secret-looking strings added in up to **300 recent commits** (with base64 decoding where useful).
- Infrastructure files: `Dockerfile` using root or `:latest`, workflows using `pull_request_target`, `write-all`, inherited secrets, or actions referenced from moving branches.
- Cloudflare Workers config: `compatibility_date`, Node compatibility, secret-like `vars`, observability, `.dev.vars` coverage and tracked files, generated binding types and context patterns.

## What gets scanned

- Files in the directory tree, skipping common build and vendor folders (`node_modules`, `.git`, build output) and binary files.
- Hard limits: **5,000 files** and **1 MiB per file**. If the walk hits a limit or a file cannot be read, the report marks coverage as incomplete and scoring treats it accordingly.
- Ignore more with `.kernscanignore` (glob patterns, `#` comments) or inline `kernscan-ignore` comments.

## Ignoring findings

Create `.kernscanignore` at the scan root with one glob per line:

```gitignore
# vendored test fixtures
fixtures/**
# generated SDK
src/generated/**
```

Inline comments containing `kernscan-ignore` suppress a match on that line. Use ignores narrowly; a leaked credential that reaches a terminal can already be in shell history or CI logs.

## Masked output

Secrets and tokens are **masked** in terminal and JSON output so a report can be shared without exposing the full value. The report keeps enough of the value to locate it in your files but never prints complete credentials.

## Scoring and grades

Codebase scans start at **100** and subtract penalties per check:

- Each finding subtracts by severity: **high = 18**, **medium = 8**, **low = 3**.
- The total penalty for a check is capped at that check's weight (default 12; higher for pattern, dependency, tracked-secret, git-history, entropy, infrastructure and Cloudflare checks).
- The score is clamped to 0–100.

| Grade | Score |
| --- | --- |
| A | 90–100 |
| B | 80–89 |
| C | 70–79 |
| D | 60–69 |
| F | 0–59 |

Codebase grades use different thresholds from website grades (B is 80, not 75).

## AI triage (`--ai`)

`--ai` is available on **deep** codebase scans only. It asks a configured chat-completions provider to help triage findings.

- Only **finding metadata** is sent: rule, severity and location — never full source excerpts from the CLI.
- Values are redacted before sending, findings are batched at **15 per call**, and at most **3 calls** are made.
- The model's output is **advisory**. It cannot add, remove or change factual findings, and it never changes the score or grade.
- If no provider is configured, the scan still succeeds and reports that AI review was unavailable.

Configure a generic OpenAI-compatible endpoint:

```sh
KERNSCAN_AI_URL=https://your-endpoint/v1/chat/completions
KERNSCAN_AI_KEY=...
KERNSCAN_AI_MODEL=...
```

Or Cloudflare Workers AI:

```sh
KERNSCAN_AI_PROVIDER=cloudflare
CLOUDFLARE_ACCOUNT_ID=...
CLOUDFLARE_API_TOKEN=...
# optional: KERNSCAN_AI_MODEL; default @cf/openai/gpt-oss-20b
```

`CLOUDFLARE_ACCOUNT_ID` must be a 32-character hex account id. Only send data to a provider you are allowed to use for your codebase.

## Quota and accounts

1. `kernscan login` stores a bearer token (`~/.kernscan` for Node, `~/.kernscan.json` for Python, mode `0600`).
2. Before scanning, the CLI calls `POST /api/quota?action=consume` with `{"kind":"codebase"}`.
3. The server checks your plan and counts the scan in this week's `codebase:<email>` allowance.
4. On success the local scan runs. On `429 DEEP_QUOTA` the CLI prints the retry time and exits 1.

The plan is read from your account by the server, not from the client. See [Login & quota](/cli/account).

## Coverage caveats

- Codebase scanning is pattern- and entropy-based. It can miss secrets in unusual formats, encrypted files, or minified/generated assets.
- Git history only covers the most recent 300 commits reachable in the scanned repo.
- Non-npm ecosystems are not audited for dependency advisories.
- AI triage is advisory and quality depends on the configured model.

## CI usage

```sh
kernscan login "$KERNSCAN_EMAIL" "$KERNSCAN_PASSWORD"
kernscan scan . deep --ci --json > kernscan-report.json
```

With `--ci`, a codebase scan exits 1 when any **high**-severity finding exists or coverage is incomplete. Run `kernscan logout` afterwards on shared runners.
