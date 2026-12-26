---
description: Install and use the kernscan command line packages for Node (npm) and Python (PyPI).
---

# Command line

kernscan ships two zero-dependency CLI packages that expose the same commands and checks:

- **Node** — [`kernscan` on npm](https://www.npmjs.com/package/kernscan), Node 18+, run with `npx kernscan`.
- **Python** — [`kernscan` on PyPI](https://pypi.org/project/kernscan/), Python 3.10+, run with `kernscan` or `python -m kernscan`.

| Task | Node | Python |
| --- | --- | --- |
| Run without install | `npx kernscan example.com` | — |
| Install globally | `npm install -g kernscan` | `pip install kernscan` |
| Website scan | `kernscan example.com --deep` | `kernscan example.com --deep` |
| Codebase scan | `kernscan scan . premium` | `kernscan scan . premium` |
| Sign in | `kernscan login` | `kernscan login` |
| Show account | `kernscan whoami` | `kernscan whoami` |
| Sign out | `kernscan logout` | `kernscan logout` |
| Module entry point | — | `python -m kernscan ...` |

## Commands

```text
kernscan <domain> [--premium|--deep] [--json] [--ci]
kernscan scan <directory> [standard|premium|deep] [--ai] [--json] [--ci]
kernscan login [email] [password]
kernscan logout
kernscan whoami
```

### Website scans

```sh
kernscan example.com                 # standard (11 checks)
kernscan example.com --premium       # 14 checks
kernscan example.com --deep          # 17 checks
kernscan example.com --json          # machine-readable report
kernscan example.com --ci            # exit 1 if any check fails
```

Website scans run **locally** in the CLI. They do not need a kernscan account and do not use your advanced-scan allowance. Reports are printed, not emailed or saved.

### Codebase scans

```sh
kernscan scan ./my-app               # standard
kernscan scan ./my-app premium
kernscan scan ./my-app deep --ai
kernscan scan ./my-app --ci --json > report.json
```

Codebase scans require a signed-in account and consume **one advanced scan** from your weekly allowance before scanning. See [Codebase scans](/guide/codebase-scans) for tiers, ignores and scoring.

### Account commands

```sh
kernscan login                       # prompts for email and password
kernscan login you@example.com "pw"  # non-interactive
kernscan whoami                      # email, plan, weekly usage
kernscan logout                      # revokes the session server-side
```

See [Login & quota](/cli/account).

## Flags

| Flag | Command | Meaning |
| --- | --- | --- |
| `--premium` | website | Use the 14-check Premium depth |
| `--deep` | website | Use the 17-check Deep depth |
| `standard` / `premium` / `deep` | `scan` | Codebase tier (default `standard`) |
| `--ai` | codebase deep only | Advisory AI triage of finding metadata |
| `--json` | both | Print the complete raw JSON result |
| `--ci` | both | Exit 1 on failure: any failed check (website) or any high finding or incomplete coverage (codebase) |
| `--help` | any | Show usage |

## Environment variables

| Variable | Used by | Purpose |
| --- | --- | --- |
| `KERNSCAN_API_URL` | CLI | Override the API base (default `https://kernscan.in`) |
| `KERNSCAN_AI_URL` | `--ai` | OpenAI-compatible chat-completions endpoint |
| `KERNSCAN_AI_KEY` | `--ai` | API key for that endpoint |
| `KERNSCAN_AI_MODEL` | `--ai` | Model name |
| `KERNSCAN_AI_PROVIDER` | `--ai` | Set to `cloudflare` for Workers AI |
| `CLOUDFLARE_ACCOUNT_ID` | `--ai` | 32-character account id (Cloudflare provider) |
| `CLOUDFLARE_API_TOKEN` | `--ai` | Workers AI token (Cloudflare provider) |

## Credentials file

| Package | Path | Permissions |
| --- | --- | --- |
| Node | `~/.kernscan` | `0600` (owner read/write only) |
| Python | `~/.kernscan.json` | `0600` (owner read/write only) |

The file holds the session token, email and name. Never commit it or copy it into a container image. Remove it with `kernscan logout` (which also ends the session on the server).

## Packages in depth

- [Node package (npm)](/cli/node)
- [Python package (PyPI)](/cli/python)
- [Login & quota](/cli/account)
- [Codebase scans](/guide/codebase-scans)
- [Checks reference](/checks)
