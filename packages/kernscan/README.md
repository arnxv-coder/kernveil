# kernscan

Curated website security checks as a dependency-free Node package. One call
interrogates a live domain and returns a graded report:

- **HTTPS enforcement** - cleartext upgrade and HSTS
- **TLS certificate** - live chain validation; the serverless runtime does not expose the served certificate's exact expiry
- **Security headers** - CSP, clickjacking, MIME sniffing, referrer policy
- **SPF, DKIM, DMARC** - email authentication from live DNS
- **DNSSEC and CAA**
- **Mail routing (MX)**
- **security.txt**
- **Exposed sensitive files** - `.env`, `.git/config`, backups and friends, with
  catch-all detection so SPAs are not wrongly reported

The website API and package support three depths:

- `standard` runs the core checks.
- `premium` adds CORS preflight, homepage cookie-attribute and CSP-quality checks,
  plus extra exposed-file paths.
- `deep` includes Premium and adds scoped redirect, HTTP-method and subdomain checks.
  Redirects outside the submitted hostname are recorded but not followed.

A check that could not be completed reports `unknown` and says why. Nothing is
guessed.

## Install

```sh
npm install kernscan
```

Or run the CLI without installing:

```sh
npx kernscan example.com
npx kernscan example.com --premium
npx kernscan example.com --deep
```

## Library

```js
import { scan, CHECKS } from "kernscan";

const result = await scan("example.com", { depth: "standard" });

console.log(result.score, result.grade); // 82 "B"
for (const check of result.checks) {
  console.log(check.status, check.title, check.summary);
}
```

The result shape:

```js
{
  host, depth, scannedAt, dnsOk, addresses,
  checks: [{ rule, title, status, summary, evidence, weight, fix }],
  score, grade, totals: { fail, warn, pass, unknown }
}
```

`CHECKS` lists the curated set: `{ id, title, tier: "standard" | "premium" | "deep" }`.

## CLI

```
kernscan <domain> [--premium|--deep] [--json] [--ci]
kernscan scan <directory> [standard|premium|deep] [--ai] [--json] [--ci]
kernscan login [email] [password]
kernscan logout
kernscan whoami
```

`--json` prints the raw result, `--ci` exits 1 when any check fails (handy in
CI pipelines).

## Account and weekly quota

Website scans need no account. Codebase scans need a free kernscan account and
use one advanced scan from your plan's weekly allowance (free 2, Essential 7,
Premium 25, Elite 50; resets every 7 days):

```sh
npx kernscan login you@example.com        # prompts for password if omitted
npx kernscan whoami                       # shows plan and used/limit this week
npx kernscan scan ./my-app premium
npx kernscan logout
```

`login` stores a session token in `~/.kernscan` (mode 0600). The server checks
and increments the allowance before the local scan starts, so limits cannot be
bypassed by editing the client. Set `KERNSCAN_API_URL` to target another API
host (defaults to `https://kernscan.in`). If the allowance is used up the CLI
exits 1 without scanning; upgrade on the website or wait for the reset.

## Codebase scan

The same package scans a project directory - entirely on your machine, files
are read and never uploaded:

```sh
npx kernscan scan ./my-app              # standard tier
npx kernscan scan ./my-app standard --json
```

```js
import { codeScan } from "kernscan";

const report = codeScan("./my-app");
console.log(report.score, report.grade, report.totals);
```

The standard tier checks, following the OWASP Top 10:2025 and the OWASP
Secrets Management guidance:

- **Known credential formats** - private key blocks, AWS access key ids,
  GitHub, Google, Stripe, Slack, OpenAI and Anthropic tokens
- **Generic credential assignments** - high-entropy values behind
  `api_key = "..."`-style names, with placeholder filtering
- **Environment files** - `.env*` present, and whether `.gitignore` covers them
- **Credential config files** - `.npmrc`, `.netrc`, SSH and Postgres credentials
- **Version-control hygiene** - a missing `.env` rule in `.gitignore`

The **premium** tier adds:

- **Dangerous code patterns** - `eval`, `new Function`, disabled TLS
  verification, SQL built by concatenation, string-built shell commands, weak
  hashes, `Math.random()` for security values, open CORS, raw HTML in React,
  request-driven redirects, unsafe deserialisation, JWT handled without
  verification, weak ciphers, static IVs, path traversal, prototype pollution,
  credentials in URLs, debug mode, secrets in logs
- **Dependency vulnerabilities** - `npm audit` against lockfiles (reports
  runtime dependencies at Premium and all dependencies at Deep). Only npm
  lockfiles are audited; other ecosystems report `unknown`, never a clean pass.
- **Secret files tracked by git** - `.env`, keys and certificates in the index
- **Versions are locked** - `requirements.txt` entries must be pinned (`pkg==1.2.3`)
- **No duplicate versions** - no `_backup`, `_old`, `_v1`/`_v2` copies
- **No wasteful polling** - no `setInterval` in scanned source files

The **deep** tier adds:

- **Leaked secrets in git history** - scans the diffs of up to 300 recent
  commits for credential formats, including secrets that were later removed
  (a deleted secret is still leaked)
- **Wide entropy sweep** - every long high-entropy token in every file, with a
  base64 decode pass so an encoded secret does not hide
- **Infrastructure files** - Dockerfiles that run as root or use `:latest`,
  workflows with `pull_request_target`, `write-all` permissions, inherited
  secrets or actions pinned to a moving branch
- **Cloudflare Workers configuration** - Wrangler compatibility date and
  Node.js compatibility, secret-like `vars`, observability, `.dev.vars`
  protection, generated binding types and risky `ctx` patterns

Every codebase tier reports coverage. If the file limit is reached, the report
marks it incomplete and CI mode exits with a failure instead of implying a clean scan.

```sh
npx kernscan scan ./my-app premium
npx kernscan scan ./my-app deep --ai
```

`--ai` (deep only) asks a configured model to review the deterministic findings
as an advisory sidecar. It stays off unless a provider and its credentials are
set. The endpoint uses the OpenAI-compatible `/chat/completions` API. kernscan sends bounded finding
metadata and masked scanner evidence in batches of up to 15 findings (at most
three calls). It never reads or sends source excerpts from the CLI. Library
callers can supply excerpts explicitly after obtaining consent.

Known credential formats and credential-like values are redacted before a
request and in returned text. Redaction is best effort; review the provider's
data terms before sending security findings. The AI cannot alter the scanner's
score, findings, or severity, and its response is rejected unless it matches
the bundled strict review schema and per-finding checks. Results include
coverage and skipped refs; they never claim complete security coverage.

```sh
KERNSCAN_AI_URL=https://api.provider.example/v1 \
KERNSCAN_AI_KEY=your-key \
KERNSCAN_AI_MODEL=your-model \
npx kernscan scan ./my-app deep --ai
```

For Cloudflare Workers AI, set `KERNSCAN_AI_PROVIDER=cloudflare`,
`CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. The default model is
`@cf/openai/gpt-oss-20b`, a reasoning model with lower token costs than the 70B
option; override it with
`KERNSCAN_AI_MODEL` if needed. Create a Cloudflare API token with the
**Account > Workers AI > Read** permission. On Windows PowerShell:

```powershell
$env:KERNSCAN_AI_PROVIDER = "cloudflare"
$env:CLOUDFLARE_ACCOUNT_ID = "your-32-character-account-id"
$env:CLOUDFLARE_API_TOKEN = "your-api-token"
node packages/kernscan/bin/cli.js scan . deep --ai
```

The default model does not use Cloudflare JSON mode, so the system prompt
specifies the review schema and kernscan validates every response locally.
Workers AI's free allowance
is shared across models and measured in Neurons per day, so actual scan volume
depends on input and output size.

The 30 supplied model-evaluation fixtures can be checked without credentials:

```sh
cd node_modules/kernscan
node evals/run-evals.mjs --offline
```

To evaluate an actual model, set its provider variables and run
`node evals/run-evals.mjs --repeat 3`. Live scores measure that model's behavior;
the offline check validates fixture integrity only.

### Suppressing findings

- **`.kernscanignore`** in the project root - one glob per line, `#` starts a
  comment (`tests/`, `fixtures/*.json`). Ignored files are reported in
  `ignoredFiles`, never silently dropped.
- **Inline** - add `kernscan-ignore` to a comment on that line, for example a
  scanner that must probe plain HTTP on purpose:
  `await fetch("http://" + host + "/"); // kernscan-ignore: cleartext probe`.
  It suppresses that line only, so keep it for code that is intentional.

Secrets are masked in every finding. The result shape:

```js
{
  target, depth, filesScanned, score, grade,
  totals: { high, medium, low },
  checks: [{ id, title, status: "pass" | "warn" | "unknown", findings: [{ rule, severity, file, line, message, evidence }], count }]
}
```

Codebase scans are metered against your signed-in kernscan account: each run
consumes one advanced scan from your plan's weekly allowance (free 2, Essential
7, Premium 25, Elite 50), enforced by the API before the scan starts. Files
still never leave your machine, and the library's `codeScan()` does no network
calls.

## Honest limits

- The scanner refuses private, loopback, link-local and cloud-metadata
  addresses, so it cannot probe your internal network. DNS-rebinding between
  resolution and request is a documented residual risk.
- TLS details come from certificate transparency logs and an HTTPS handshake,
  not a raw socket - no cipher or chain detail.
- DKIM only reads common selectors; a custom selector reads as `unknown`.
- Exposed-file detection cannot tell identical content served at two real
  paths apart; a catch-all host reports `unknown`.

## License

MIT. The engine is shared with the kernscan app at
[kernscan.in](https://kernscan.in).
