# kernscan (Python)

The Python port of the [`kernscan`](https://www.npmjs.com/package/kernscan) npm
package: curated website and codebase security checks, zero dependencies
(Python 3.10+).

- **Website scan** - HTTPS/HSTS, TLS certificate, security headers, SPF,
  DKIM, DMARC, DNSSEC, CAA, MX, security.txt and exposed sensitive files.
  `premium` adds CORS preflight, homepage cookie and CSP-quality checks plus
  extra file paths; `deep` adds scoped redirects, HTTP-method and subdomain checks.
- **Codebase scan** - three tiers: `standard` (secrets by known format,
  high-entropy assignments, `.env` hygiene, credential files), `premium`
  (dangerous code patterns, dependency audit, secret files tracked by git, pinned requirements, no duplicate version copies, no wasteful polling)
  and `deep` (git history, a base64-aware entropy sweep, infrastructure
  files, Cloudflare Workers configuration) with optional AI triage.

Private, loopback, link-local and cloud-metadata addresses are refused
before anything is contacted, and codebase scans run entirely on your
machine - files are read, never uploaded.

## Install

```sh
pip install kernscan
```

## CLI

```
kernscan <domain> [--premium|--deep] [--json] [--ci]
kernscan scan <directory> [standard|premium|deep] [--ai] [--json] [--ci]
kernscan login [email] [password]
kernscan logout
kernscan whoami
```

`--json` prints the raw report; `--ci` exits 1 when a check fails.

## Account and weekly quota

Website scans need no account. Codebase scans need a free kernscan account and
use one advanced scan from your plan's weekly allowance (free 2, Essential 7,
Premium 25, Elite 50; resets every 7 days):

```sh
kernscan login you@example.com        # prompts for password if omitted
kernscan whoami                       # plan and used/limit this week
kernscan scan ./my-app premium
kernscan logout
```

`login` stores a session token in `~/.kernscan.json` (mode 0600). The server
checks and increments the allowance before the local scan starts, so limits
cannot be bypassed by editing the client. Set `KERNSCAN_API_URL` to target
another API host (defaults to `https://kernscan.in`). If the allowance is used
up the CLI exits 1 without scanning; upgrade on the website or wait for reset.

You can also run it as a module: `python -m kernscan whoami`.

## Library

```python
from kernscan import scan, code_scan

web = scan("example.com", depth="premium")    # standard | premium | deep
print(web["score"], web["grade"])

code = code_scan("./my-app", depth="premium")
for check in code["checks"]:
    print(check["status"], check["title"])
```

The AI triage for deep codebase scans stays off unless `KERNSCAN_AI_URL`,
`KERNSCAN_AI_KEY` and `KERNSCAN_AI_MODEL` are set (any OpenAI-compatible
endpoint). Only the finding lines are sent - never your code.

## Tests

```sh
python -m pytest
```

## License

MIT. The checks are shared with the kernscan app at
[kernscan.in](https://kernscan.in).
