# AGENTS.md — kernscan project instructions

Read this first. It is maintained by Codex and this agent. If it says something is a rule,
it is a rule — tell me if you see a contradiction and we fix it together.

## What this is

kernscan — a real security-scanner product:
React 18 + Vite SPA + Vercel serverless API (shared code in `api/_lib`; max 5 top-level
functions due to the Hobby 12-function limit) + optional Neon Postgres (falls back to
in-memory when no `DATABASE_URL`/`POSTGRES_URL`).
Live: https://kernscan.in · Repo: https://github.com/arnxv-coder/kernscan (branch `main`).
Architecture dossier (read-only reference): `KERNSCAN_REPO_HANDOFF.md`.
Operational handoff: `SUCCESSION.md`. Codex setup prompt: see `CODEX-SETUP.md`.

## Machine quirks (Windows / PowerShell)

- Use `npm.cmd` / `npx.cmd` only — plain `npm` fails (npm.ps1 execution policy).
- Lint via: `node node_modules/eslint/bin/eslint.js .` (plain `npx eslint .` is unreliable here).
- PowerShell prints npm warnings as errors and sets `$LASTEXITCODE=1` even on success —
  judge by output text, not the exit code.
- Node is v24.18.0 (package engines say 22.x → harmless EBADENGINE warning).
- Python 3.13 + Playwright: drive Chrome with
  `p.chromium.launch(channel="chrome", headless=True)` (headless shell is NOT installed).
- `claude` CLI is broken on this machine. `websearch` returns HTTP 402 (credits exhausted) —
  use `webfetch` or the GitHub API.

## Commands

| Task | Command |
|---|---|
| Dev server | `npm.cmd run dev` (frontend) / `npm.cmd run dev:api` (vercel dev) |
| Build | `npm.cmd run build` |
| Preview (QA) | `npm.cmd run preview -- --port 4173 --strictPort` |
| Tests | `npm.cmd test -- --run` (expect ~149 passed / 16 files) |
| Lint | `node node_modules/eslint/bin/eslint.js .` (expect 0 errors, 7 warnings OK) |
| DB migrate | `npm.cmd run db:migrate` (needs `DATABASE_URL`) |
| Sync scanner pkg | `npm.cmd run sync:scanner` |
| Codebase self-scan | `node packages/kernscan/bin/cli.js scan . deep` (expect 100/A) |

## Gates — run all before every commit

1. `npm.cmd test -- --run` → ~149 passed.
2. `node node_modules/eslint/bin/eslint.js .` → 0 errors.
3. `npm.cmd run build` → clean.
4. Visual/functional QA with Python Playwright against the preview (4173) — see SUCCESSION.md §5
   (prod-audit, e2e-demo, shots, deep-crawl recipes; the temp dir gets partially cleaned, so
   rebuild them if missing).
5. Push to `main`, then verify `/api/health` reports the new commit SHA.

Known audit false positives (do not chase): /admin login gate "empty main"; hidden
1×1 `input.visually-hidden` file inputs on /demo-cloud|backups|identity|activity;
/demo activity-feed contrast nodes during fade-in (settles ≥4.5:1).

## Skills

Project-installed (in `.agents/skills/`, untracked): cartoon-3d-short, charles-unslop,
code-simplifier, frontend-design, mobile-agent-testers, scrolltide-ai-studio, setup,
sprite-stacking, vercel-react-best-practices, visualize.
Install more: `npx.cmd --yes skills add <owner/repo> -p -a opencode -s '*' -y`.
Note: `anomalyco/rune` is a UI framework repo, not a skill (no SKILL.md) — do not retry it.

## Never commit (hard rule)

Leave these UNTRACKED, always:

```
LAUNCH-CONTENT.md   NEXT-MOVE.md   RESEARCH-ADDENDUM.md   REVAMP.md
skills-lock.json    .agents/       KERNSCAN_REPO_HANDOFF.md
SUCCESSION.md       CODEX-SETUP.md
```

`.agents/` must also stay excluded from ESLint + Vitest (it holds downloaded skills).

## Design rules (the user rejects generic/AI-looking UI)

- Dark "vault" identity (light paper theme included); Sora display, IBM Plex Sans text,
  JetBrains Mono data; self-hosted fonts from `/fonts/`; zero third-party font requests.
- Brand mark: emerald tile + slit K + finding dot (small cut ≤22px); see BrandMark in
  `src/components/Icons.jsx`, assets in `public/brand/`, README "Design".
- 12px minimum type floor everywhere; 24px minimum tap targets.
- Severity colours only for status.
- Hit-area rules: `.prose a` at 25px (padding-block 3px), `.prose-back a` at 25px,
  `.brand-mark` sizing rules in base.css.
- Real `<button>` rows for a11y (demo queue/action rows use stretched `.row-open` buttons).

## Open objectives (status)

1. Security audit (m09434) — PAUSED, awaiting your review. Drafted findings:
   GitHub token in `localStorage` (`src/lib/githubScan.js:114`, CWE-922); admin secret in
   `sessionStorage` (`src/pages/AdminPage.jsx:74,122,203`); dev secret fallback
   (`api/_lib/verifyToken.js:27`); no `/api/admin` rate limit; no CSRF on state POSTs;
   CSP `'unsafe-inline'`, no `frame-ancestors`. Also extract the audit PDF checklist (m01505)
   from `C:\Users\playn\AppData\Local\Temp\opencode\uploads\3306e417-a2ee-4b84-b5a1-87decd793d27\Pre-Launch-Security-Audit-mayankshah_ai.pdf`.
2. Perfection loop (m06603) — continue BUILD/FIND BUGS/RESPONSIVE/RESEARCH → AGAIN.

## Key architecture pointers

- 5 serverless endpoints only: `api/scan|verify|auth|admin|health`.
- `api/_lib/scanCore.js` ~50KB scanner: 11 standard checks + deep extras (http-methods,
  redirect-chain, subdomains, exposed-files); SSRF guard blocks if ANY resolved address is
  non-public.
- Auth: stateless HMAC verification tokens (`api/_lib/verifyToken.js`, max 5 tries,
  10-min TTL) + SHA-256-hashed session cookies (`api/_lib/session.js`, 30 days). No passwords.
- DB is optional; queries are parameterized; rate limits are atomic upserts
  (`api/_lib/store.js` hitLimit).
- AI is AI-assisted only: deterministic rules decide findings; AI summarizes the top 40 lines.
- `db/schema.sql` defines `users` and `sessions` 4× each (accidental duplication).
