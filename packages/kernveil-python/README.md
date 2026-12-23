# kernveil (Python)

The Python port of the [`kernveil`](https://www.npmjs.com/package/kernveil) npm
package: curated website and codebase security checks, zero dependencies
(Python 3.10+).

- **Website scan** - HTTPS/HSTS, TLS certificate, security headers, SPF,
  DKIM, DMARC, DNSSEC, CAA, MX, security.txt and exposed sensitive files.
  `premium` adds CORS preflight, homepage cookie and CSP-quality checks plus
  extra file paths; `deep` adds scoped redirects, HTTP-method and subdomain checks.
- **Codebase scan** - three tiers: `standard` (secrets by known format,
  high-entropy assignments, `.env` hygiene, credential files), `premium`
  (dangerous code patterns, dependency audit, secret files tracked by git)
  and `deep` (git history, a base64-aware entropy sweep, infrastructure
  files, Cloudflare Workers configuration) with optional AI triage.

Private, loopback, link-local and cloud-metadata addresses are refused
before anything is contacted, and codebase scans run entirely on your
machine - files are read, never uploaded.

## Install

```sh
pip install kernveil
```

## CLI

```
kernveil <domain> [--premium|--deep] [--json] [--ci]
kernveil scan <directory> [standard|premium|deep] [--ai] [--json] [--ci]
```

## Library

```python
from kernveil import scan, code_scan

web = scan("example.com", depth="premium")    # standard | premium | deep
print(web["score"], web["grade"])

code = code_scan("./my-app", depth="premium")
for check in code["checks"]:
    print(check["status"], check["title"])
```

The AI triage for deep codebase scans stays off unless `KERNVEIL_AI_URL`,
`KERNVEIL_AI_KEY` and `KERNVEIL_AI_MODEL` are set (any OpenAI-compatible
endpoint). Only the finding lines are sent - never your code.

## Tests

```sh
python -m pytest
```

## License

MIT. The checks are shared with the Kernveil app at
[kernveil.vercel.app](https://kernveil.vercel.app).
