---
description: All website and codebase checks kernscan runs, what each status means, and how scores are calculated.
---

# Checks

Every check returns one of four statuses and a short explanation; failing and warning checks also include evidence and a fix.

| Status | Meaning |
| --- | --- |
| `pass` | The check confirmed the good configuration |
| `warn` | Something looks weak, incomplete or could not be fully confirmed |
| `fail` | A concrete problem was found |
| `unknown` | The scanner could not determine the answer (blocked, timed out, not applicable) |

`unknown` never counts as a failure in the score, but it means the result is incomplete and should be verified by hand.

## Website checks

### Standard — 11 checks

| Rule | What it looks at | Typical fix |
| --- | --- | --- |
| `https-enforced` | HTTP redirects to HTTPS and HSTS is sent | Redirect all HTTP, add `Strict-Transport-Security` |
| `tls-certificate` | Certificate validity from Certificate Transparency logs | Renew or reissue for all hostnames |
| `security-headers` | CSP, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy` | Add the missing headers |
| `spf` | SPF record for the domain | Publish a single valid SPF record ending in `-all` or `~all` |
| `dkim` | DKIM selectors commonly used by mail providers | Publish the provider's DKIM key |
| `dmarc` | DMARC policy (`none`, `quarantine`, `reject`) | Move to `quarantine`/`reject` with reporting |
| `dnssec` | DS/DNSKEY records | Enable DNSSEC at the DNS provider and registrar |
| `caa` | CAA records restricting who may issue certificates | Add `issue` records for your CA |
| `mx` | Mail routing records | Remove unused MX or add SPF/DMARC if mail is used |
| `security-txt` | `/.well-known/security.txt` contact and expiry | Publish a current file |
| `exposed-files` | Publicly served sensitive paths (`.env`, `.git/config`, backups, keys, …) | Remove the file from the web root and rotate any secret |

### Premium adds 3

| Rule | What it looks at |
| --- | --- |
| `cors-policy` | Whether cross-origin responses allow any origin, especially with credentials |
| `cookie-security` | `Secure`, `HttpOnly` and `SameSite` on cookies set by the homepage |
| `csp-quality` | Whether a CSP is present but weakened by `unsafe-inline`, `unsafe-eval`, `*` or missing directives |

### Deep adds 3 more (17 total)

| Rule | What it looks at |
| --- | --- |
| `http-methods` | `OPTIONS`/`TRACE` handling and `Server` / `X-Powered-By` version disclosure |
| `redirect-chain` | Redirect hops: downgrade to HTTP, ending off HTTPS, or leaving the host |
| `subdomains` | A small list of common subdomain names resolved through public DNS. Only sensitive names are probed |

## Scores & grades

### Website score

Checks carry a weight. Passing checks add no penalty; failed, warned and unknown checks add their weight.

```text
maxWeight = 100 + sum(all check weights)
penalty   = sum(weights of checks that are not pass)
score     = max(0, round(100 - penalty / maxWeight * 100))
```

Grades:

| Grade | Score |
| --- | --- |
| A | 90–100 |
| B | 75–89 |
| C | 60–74 |
| D | 40–59 |
| F | below 40 |

## Codebase checks

Codebase scans run locally in the Node and Python packages. Files are skipped if they match `.kernscanignore` or contain `kernscan-ignore`, and standard skips (`node_modules`, `.git`, build output, binaries, files over 1 MiB). Up to 5,000 files are scanned; if coverage is incomplete the result is marked accordingly.

| Rule | Tier | Looks for |
| --- | --- | --- |
| `secrets` | standard | Known credential formats: private keys, AWS keys, GitHub tokens, Google API keys, Stripe live keys, Slack tokens, OpenAI and Anthropic keys |
| `generic-credentials` | standard | High-entropy values assigned to secret-like names |
| `env-files` | standard | `.env*` files present, ignored, and whether real secrets appear in them |
| `config-files` | standard | Credential config files such as `.npmrc`, `.netrc`, SSH files and Postgres URLs |
| `gitignore-gaps` | standard | Sensitive local files that are not ignored by git |
| `code-patterns` | premium | Dangerous constructs: `eval`, `new Function`, disabled TLS verification, SQL concatenation, shell strings, weak hashes, insecure randomness, open CORS, unsafe HTML insertion, request-driven redirects, unsafe deserialization, JWT decode without verify, weak ciphers, static IVs, path traversal, prototype pollution, credentials in URLs, debug mode, secrets in logs |
| `dependencies` | premium | `npm audit` advisories from lockfiles (runtime dependencies at Premium; all dependencies at Deep) |
| `versions-locked` | premium | `requirements.txt` entries are pinned (`pkg==1.2.3`)
| `duplicate-versions` | premium | No duplicate version copies (`_backup`, `_old`, `_v1`/`_v2` filenames)
| `wasteful-polling` | premium | No `setInterval` in scanned source files
| `tracked-secrets` | premium | Secret-looking files committed to git |
| `git-history` | deep | Secrets ever committed, scanning up to 300 recent commits |
| `entropy-sweep` | deep | Wider entropy sweep including base64-decoded content |
| `infra` | deep | Risky infrastructure defaults in Dockerfiles and CI workflows (`pull_request_target`, `write-all`, inherited secrets, moving action refs, root/`:latest` containers) |
| `cloudflare` | deep | Cloudflare Workers config: compatibility date, Node compat flags, secret-like `vars`, observability, `.dev.vars` handling, generated binding types and `ctx` patterns |
| `scan-coverage` | deep | Reports `unknown` when file or size limits truncated the scan |

Found secrets are masked in output; the scanner reports enough to locate a value without printing the whole secret.

### Codebase score and grades

Each finding deducts a fixed penalty per check, capped by the check's weight: high = 18, medium = 8, low = 3, default check weight 12. Scores start at 100 and are clamped to 0–100.

| Grade | Codebase score |
| --- | --- |
| A | 90–100 |
| B | 80–89 |
| C | 70–79 |
| D | 60–69 |
| F | below 60 |

Codebase grades use stricter cut-offs than website grades.

## What the scanner does not do

- No exploit attempts, brute force, authenticated testing or write operations.
- No real vulnerability scanning of application logic; risky patterns are heuristics and can miss context.
- Website TLS checks use public certificate data, not every cipher or chain configuration.
- DKIM covers common selectors, and SPF/DMARC checks are syntactic.
- Pattern matching cannot prove the absence of a secret or leak.
