# kernscan — Marketing Site & Interactive Product Demo

kernscan gives growing companies one clear workspace to discover exposed assets, understand the risk, and take the next right step — without a dedicated security team.

This repository is a **React (Vite) single-page application** with three experiences:

1. **Marketing site** (`/`) — a dark, cinematic, animated one-pager.
2. **Product demo** (`/demo`, `/demo-assets`, `/demo-findings`, `/demo-finding`, `/demo-connectors`, …) — a fictional example workspace mirroring the product’s screens.
3. **Free domain scanner** (`/scan`) — the one real product, backed by serverless functions in `api/`.

**All demo data is fictional.** Nothing connects to a real product, cloud account, or repository. Connector states (available / planned / coming soon) are illustrative only, and every demo page is labeled as a demo.

## Run it

```bash
npm install
npm run dev        # local dev server
npm run dev:api    # local dev with the /api functions (needs the Vercel CLI)
npm run build      # production build into dist/
npm run preview    # serve the production build locally
npm test           # unit + handler tests (Vitest)
npm run lint       # ESLint
node scripts/load-test.mjs --url https://kernscan.in/api/health --concurrency 5 --duration 5
```

## Documentation site (`docs/`)

User-facing documentation lives in `docs/` as a self-contained VitePress site, published at [docs.kernscan.in](https://docs.kernscan.in):

```powershell
cd docs
npm install
npm run dev      # local docs server
npm run build    # static output in docs/.vitepress/dist
npm run preview  # preview the production build
```

Deploy it as its own Vercel project with no changes to the main app project:

1. In Vercel, **Add New → Project** and import this repository again.
2. Set **Root Directory** to `docs`. VitePress is detected; the build command is `npm run build` and the output directory is `.vitepress/dist`.
3. Deploy, then open **Project → Settings → Domains** and add `docs.kernscan.in`.
4. In Cloudflare DNS for `kernscan.in`, add a `CNAME` record `docs` → `cname.vercel-dns.com` with proxy **off** (DNS only). Remove conflicting A/AAAA records for `docs`.
5. After the certificate is issued, check `https://docs.kernscan.in/` and `https://docs.kernscan.in/api/`.

`docs/vercel.json` adds clean URLs, immutable caching for `/fonts` and hashed assets, and security headers. The docs have no server-side functions and do not touch the main site's API or database.

## Routes

| Page | Route |
| --- | --- |
| Marketing site | `/` |
| Free domain scanner | `/scan` |
| Workspace entry | `/demo-entry` |
| Overview | `/demo` |
| Assets inventory | `/demo-assets` |
| Findings list | `/demo-findings` |
| Finding detail | `/demo-finding?id=publicly-exposed-storage` |
| Connectors | `/demo-connectors` |
| Reports | `/demo-reports` |
| Plans & usage | `/demo-plans` |
| Activity | `/demo-activity` |
| Notifications | `/demo-notifications` |
| Backups | `/demo-backups` |
| Identity | `/demo-identity` |
| Cloud checks | `/demo-cloud` |
| Website checks | `/demo-website` |

Finding detail is driven by `?id=` and falls back to a “Finding not found” state for unknown ids.

## Structure

```
index.html                  Vite entry (fonts, favicon, reduced-motion pre-paint script)
vite.config.js              Vite + React config (vendor chunk splitting)
vercel.json                 Vite framework, SPA rewrites, security headers
api/
  scan.js                   POST /api/scan  - run the scanner, optional report email
  verify.js                 POST /api/verify - request the 6-digit code
  health.js                 GET  /api/health - configuration check (booleans only)
  admin.js                  GET/POST /api/admin - leads, scans and re-scan (ADMIN_SECRET)
  vitals.js                 POST /api/vitals - anonymous Core Web Vitals samples
  lib/scanCore.js           Scanner engine (dependency-free)
  lib/verifyToken.js        Signed, attempt-limited verification tokens
  lib/mailer.js             Brevo / Resend transport
  lib/emailGuard.js         Address normalisation + typo hints
  lib/reportEmail.js        Branded report HTML + text
  lib/db.js                 Optional Postgres client (DATABASE_URL)
  lib/store.js              Saved scans/leads + shared rate-limit buckets
  lib/adminAuth.js          Timing-safe ADMIN_SECRET check
db/schema.sql               Idempotent schema (scans, leads, rate_limits)
scripts/db-migrate.mjs      Applies db/schema.sql (npm run db:migrate)
scripts/sync-scanner-pkg.mjs Copies the scanner engine into the npm package
packages/kernscan/          The curated checks as a dependency-free npm package
                            (kernscan: library + CLI; npm run sync:scanner)
src/
  main.jsx                  Router + body-class + error boundary + motion notice
  lib/web.js                Shared helpers + motion-preference system (React)
  lib/rum.js                Anonymous Core Web Vitals collection
  lib/data.js               All seeded demo data (fictional Acme Retail)
  lib/anim.jsx              GSAP registration + shared dashboard kit + icons
  hooks/useMarketingFx.js   Marketing page animations (GSAP + ScrollTrigger + Motion)
  hooks/useDashboardFx.js   Overview entrance effects
  components/MotionNotice.jsx  Reduced-motion notice + “Enable animations” override
  components/ErrorBoundary.jsx Calm recovery page for render errors
  components/Icons.jsx      Shared SVG components
  components/demo/           Demo badge atoms
  pages/MarketingPage.jsx   Marketing one-pager
  pages/ScanPage.jsx        Free domain scanner
  pages/AdminPage.jsx       Internal admin (/admin, ADMIN_SECRET)
  pages/NotFoundPage.jsx    Real 404
  pages/demo/               Demo layout + workspace pages
tests/                      Vitest suites (scanner core, SSRF guard, tokens, mailer, handlers)
.github/workflows/ci.yml    Lint + test + build on every push
styles/
  fonts.css                 Self-hosted Inter / JetBrains Mono (variable, latin)
  tokens.css                Design tokens (color, type, spacing, radius, shadow, motion)
  base.css                  Reset + shared atoms (buttons, badges, severity, reveals, modals)
  marketing.css             Marketing site styles
  scan.css                  Scanner page styles
  dashboard.css             Demo workspace shell + pages
```

## Animation stack

Two animation libraries are used purposefully, side by side:

- **GSAP + ScrollTrigger** (npm `gsap`) — hero intro timeline, idle ambient motion (scanline, levitation, pulses), scroll-linked reveals and parallax, HUD tilt, and table/row transitions in the demo.
- **Motion** (npm `motion`, formerly Framer Motion) — the overview risk-trend chart draw and micro-pulse interactions.

Both respect `prefers-reduced-motion`, with an explicit in-page override (“Enable animations”) so the OS preference can be opted out of per site. All entries, reveals, and count-ups resolve to their final state instantly when reduced motion is requested.

## Design

- Two themes on one system: dark "vault" canvas (`#0a0a0b`, default) and light "precision instrument" paper (`#fbfbf9`), with a single emerald signal family (`#16C784` brand mark, `#109669` light accent, `#63d2a9`/`#7fe0bd` on dark). Severity uses a calm red / orange / amber / green ramp only for status.
- Sora for display, IBM Plex Sans for UI and body copy, JetBrains Mono for data, records and evidence — all self-hosted from `public/fonts/`.
- All color, type, spacing, radius, shadow, and motion values are tokenized in `styles/tokens.css`.
- Brand: the kernscan mark is an emerald rounded tile holding an ink K split by a scan slit, with a finding dot at its right (the small cut drops the slit and thickens the dot at ≤22px, including the favicon). `src/components/Icons.jsx` (`BrandMark`) is the live implementation; the standalone mark, outlined Sora wordmark and lockups are in `public/brand/`, and favicons / manifest icons / `og.png` are generated from the same geometry.
- Decorative effects that read as "AI-generated" are deliberately absent: no radial-gradient mesh backgrounds, no glow orbs, no glassmorphism, no fake scan-line or sweep animations.

## Free domain scanner (`/scan`)

A public, real (not simulated) domain scanner. This is the only part of the app that
contacts infrastructure over the network, and it is the only part that is a product
rather than a demo.

**`api/_lib/scanCore.js`** — the engine. Dependency-free, runs unchanged on a serverless
function. Eleven checks:

| Check | Method | Honest limits |
| --- | --- | --- |
| HTTPS enforcement | `fetch` over HTTP/HTTPS | — |
| TLS certificate | HTTPS reachability + `crt.sh` CT logs | Cannot open a raw socket, so no cipher/chain detail |
| Security headers | Response headers | — |
| SPF | DNS-over-HTTPS | — |
| DKIM | DNS-over-HTTPS, 6 common selectors | Custom selectors read as `unknown`, not `fail` |
| DMARC | DNS-over-HTTPS | — |
| DNSSEC | DNS-over-HTTPS (DS record) | — |
| CAA | DNS-over-HTTPS | — |
| MX | DNS-over-HTTPS, MX hosts resolved | Stops after 5 MX hosts |
| security.txt | `/.well-known/security.txt`, `/security.txt` | A catch-all HTML shell is not accepted as a real file |
| Exposed files | 5 paths, with catch-all detection | Cannot distinguish identical content served at two different real paths |

**Catch-all / soft-404 detection.** Many hosts answer *every* path with HTTP 200 and the
same page — Vite/React/Next SPAs on Vercel and Netlify, static hosts, and many CMSs. A
naive "did `/.env` return 200?" test therefore reports five critical vulnerabilities on
every SPA in the world. Before probing, the check requests a random path that cannot
exist and treats any matching response as the catch-all page. It also rejects HTML
responses (a real `.env` or `.sql` file is never HTML) and anything identical to the site
root. When every probe matches the catch-all and nothing can be confirmed, the result is
`unknown`, not `fail`.

A check that cannot complete reports `unknown` and says why. Nothing is ever guessed.
Scans resolve the host first and refuse private, loopback, link-local and
`169.254.169.254` targets, so the scanner cannot be used as an internal network probe.

**`api/scan.js`** — the endpoint.

```
POST /api/scan  { "host": "example.com" }
  -> { preview: { host, resolvable, score, grade, totals, issues }, report: null, gated: true }

POST /api/scan  { "host": "example.com", "email": "you@company.com" }
  -> { preview, report: null, gated: false, emailed: true, emailedTo, leadCaptured: true, notified, saved }
```

The full report is emailed to the visitor as a branded HTML message with a plain-text
alternative. `emailed: true` means the report is in their inbox and `report` is `null`.
If delivery fails, `emailed: false` and the full report is returned in `report` so the
page can show it instead — a visitor never dead-ends on a send failure. The lead is
captured and the owner notified in every case.

Rate limiting is best-effort. With `DATABASE_URL` set, the hourly limits are shared
buckets in Postgres, so they hold across instances; without it they are in-memory and
reset on cold start. The scanner's per-IP in-flight cap is always per-instance.

### Premium and Deep scans

`POST /api/scan` accepts `"depth": "premium"` or `"depth": "deep"`. Premium adds
CORS preflight, homepage cookie-attribute and CSP-quality checks, plus five more
exposed-file paths. Deep adds scoped subdomain, redirect-chain and HTTP-method
checks, plus eight further exposed-file paths. Redirect destinations outside the
submitted hostname are recorded but never requested.

Premium and Deep scans share the existing advanced-scan allowance and are metered
per 7 days:

| Plan | Price (INR) | Premium or Deep scans / week |
| --- | --- | --- |
| Free | 0 | 2 |
| Essential | 299 | 7 |
| Premium | 399 | 25 |
| Elite | 499 | 50 |

The allowance belongs to the identity behind the scan: a verified email address when
there is one, otherwise the network. With no database everyone is on Free.

Plans live in the `subscribers` table and are assigned with:

```
node scripts/set-plan.mjs you@example.com premium
```

Checkout is wired to Razorpay at `/checkout?plan=<id>`. Set
`VERCEL_RAZORPAY_KEY_ID`, `VERCEL_RAZORPAY_KEY_SECRET` and
`VERCEL_RAZORPAY_WEBHOOK_SECRET`, then add a webhook in the Razorpay Dashboard
(Settings -> Webhooks):

- URL: `https://kernscan.in/api/razorpay-webhook`
- Events: `payment.captured`, `order.paid` and the `subscription.*` events
- Secret: the same value as `VERCEL_RAZORPAY_WEBHOOK_SECRET`

The webhook verifies `x-razorpay-signature` (HMAC-SHA256 of the raw body) and
is idempotent on `x-razorpay-event-id`. It reads the plan from the order's
`notes` (`{ plan, email }`), falling back to fetching the order from Razorpay,
and only attaches the plan when the captured amount covers the plan price in
INR. `subscription.charged` grants or renews the plan from its captured
payment; `subscription.cancelled`, `subscription.completed` and
`subscription.halted` return the subscriber to `free`. Other subscription
lifecycle events are acknowledged with a 200 so Razorpay does not retry them.

The landing "Pay" flow creates a Razorpay Order with `notes: { plan, email }`
and `/checkout/success` verifies the payment server-side before showing the
plan. Even if the buyer closes the tab after paying, the webhook above
attaches the plan.

Deep responses include `quota: { plan, planName, limit, used, remaining, resetsInMins }`,
and an exhausted allowance answers `429` with `code: "DEEP_QUOTA"`.

### Saved scans and the admin page

When `DATABASE_URL` is set (Vercel Postgres / Neon), every verified scan is saved with
its lead, and the same table backs the shared rate limits. Run the schema once:

```
npm run db:migrate
```

`/admin` is a small internal UI (the secret is kept in sessionStorage, never in the
bundle): it lists leads and scans, opens a full stored report, and can re-scan a host.
`ADMIN_SECRET` is required for `/api/admin`; without it the endpoint returns 401, and
without a database it returns 503. Saving is best-effort: a database outage never
blocks a visitor's scan or email.

### Performance

The app is a client-rendered SPA, so the work that matters is what the browser
downloads and when:

- **Self-hosted fonts** (`styles/fonts.css`): two variable woff2 files (latin) served
  from `/fonts` with a one-year immutable cache and preloaded in `index.html`. No font
  CDN and no third-party origins remain.
- **Per-route JavaScript**: demo and admin pages are lazy `import()`s; vendor code is
  split into gsap / motion / react / vendor chunks (`vite.config.js`) for long-lived
  caching.
- **Loading skeletons** on `/scan` and `/admin` instead of blank waits, and the
  scanner sends the report email and writes the database rows concurrently.
- **Request discipline**: double submits are ignored, a reset ignores late responses,
  a stale admin response cannot overwrite a newer tab, and every outbound call has a
  timeout (scanner 6s, mail 8s). The dashboard and sign-in client coalesce identical
  in-flight requests so a double click never doubles server work, and transient
  database read errors are retried with exponential backoff (3 attempts).
- **Load checks**: `scripts/load-test.mjs` runs a bounded concurrent burst against any
  URL and prints req/s plus p50/p95/p99 latency, for comparing deploys without extra
  tooling.
- **Admin lists page** with `limit`/`offset` instead of loading everything.
- **Compression, CDN and load balancing** are handled by Vercel's edge for static
  files and functions; hashed `/assets` and `/fonts` are cached as immutable.
- **Real-user monitoring**: `src/lib/rum.js` collects LCP, INP, CLS, FCP and TTFB and
  beacons them to `/api/vitals` (always 204). Samples are stored only when a database
  is configured and summarized under the Vitals tab in `/admin`.
- **Keep functions near the database**: set the Vercel function region to the Neon
  region (Project → Settings → Functions) so queries do not cross the ocean.

Deliberately not used here: server-side rendering (the marketing page is a Vite
SPA; prerendering it would need an extra build step), horizontal app-level
sharding (Vercel runs a stateless function per request against Neon), and
long-list virtualization (admin lists are capped at 200 per page). Shared Redis
caching, the Postgres-backed job queue, timeouts and circuit breakers, OTLP
tracing export, automated backups and rollback are covered in the operations
section below.

### ⚠️ Before email works for real visitors: verify a sender

Brevo can deliver to any recipient once `BREVO_FROM` is a verified sender. Resend's
test mode only permits sending to the address on the Resend account, so it is a
fallback for local testing rather than a production path.

To set it up:

1. Own a domain (a `*.vercel.app` subdomain cannot be used as a sending domain —
   Vercel does not expose DNS control for it).
2. At [brevo.com](https://www.brevo.com), add that domain as a sender and create the
   DNS records Brevo gives you.
3. Set `BREVO_FROM` to an address on the verified domain, e.g.
   `kernscan <scan@yourdomain.com>`, and `BREVO_API_KEY` to your Brevo API key.

Until a sender is verified, the scan still works and the report is shown on screen,
but no email is delivered.

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `BREVO_API_KEY` | no | Preferred mail provider — can deliver to any recipient |
| `BREVO_FROM` | no | Verified Brevo sender, e.g. `kernscan <scan@yourdomain.com>` |
| `RESEND_API_KEY` | no | Fallback provider; test mode only reaches the account address |
| `LEADS_FROM` | no | Resend sender when Resend is used (defaults to `onboarding@resend.dev`) |
| `LEADS_EMAIL` | no | Where owner lead alerts are delivered |
| `VERIFY_SECRET` | in production | Signs the verification-code tokens; `/api/scan` refuses to run on Vercel without it |
| `DATABASE_URL` | no | Postgres (Vercel/Neon). Enables saved scans/leads, shared rate limits and `/admin`; `POSTGRES_URL` is accepted as a fallback |
| `ADMIN_SECRET` | for /admin | Protects `/api/admin` and the `/admin` page |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | no | Upstash Redis REST for the shared scan-preview cache; without it the cache is per-instance memory |
| `CRON_SECRET` | recommended | Bearer secret for `/api/jobs` (Vercel cron sends it automatically); `/api/admin` re-drains the queue and `x-admin-secret` also works |
| `OTEL_EXPORTER_OTLP_ENDPOINT` / `OTEL_SERVICE_NAME` / `OTEL_EXPORTER_OTLP_HEADERS` | no | Export request spans over OTLP/HTTP; request/trace IDs are always logged |
| `VERCEL_RAZORPAY_KEY_ID` / `VERCEL_RAZORPAY_KEY_SECRET` | for /checkout | Razorpay checkout orders and payment verification |
| `VERCEL_RAZORPAY_WEBHOOK_SECRET` | for the webhook | HMAC secret for `/api/razorpay-webhook` (Razorpay Dashboard -> Webhooks) |

### Resilience, security and operations

- **Passwords** are hashed with Argon2id (`m=19456, t=2, p=1`, 32-byte key) using Node's native implementation when available and `@noble/hashes` otherwise. Legacy scrypt hashes still verify and are transparently rehashed on the next successful login.
- **Scan preview cache**: standard, unverified scans of the same host reuse a 60-second preview (`scan:v1:<depth>:<host>`) from Upstash Redis when configured, else per-instance memory. Deep scans and verified scans are never cached.
- **Outbound resilience**: Razorpay, Brevo and Resend calls run with an 8-second timeout and a 5-failure / 30-second breaker. When a provider is down the API returns a clear fallback instead of hanging; breaker state is per instance.
- **Checkout and webhook**: `POST /api/checkout` accepts `Idempotency-Key` (or `idempotency_key`) and returns the original order for 24 hours, so double clicks and retries never create two orders. Checkout is rate limited per IP (20 requests / 10 minutes). `/api/razorpay-webhook` verifies the HMAC signature, is idempotent on the Razorpay event id, enforces the paid amount against the plan price and applies `payment.captured`, `order.paid`, `subscription.charged` and subscription revocation events.
- **Retries in a queue**: owner lead alerts and failed report emails can be handed to `/api/jobs` (Postgres-backed, skip-locked claims, 1m/5m backoff, max 3 attempts). The daily Vercel cron (`0 3 * * *`) drains it; the scan response still finishes promptly via `waitUntil`.
- **Observability**: every handler is wrapped with `instrument()`, which attaches `x-request-id` and `x-trace-id`/`traceparent`, emits one JSON request line (route, status, duration — never bodies or secrets) and records latency samples. `/api/health` reports live per-route p50/p95/p99 in `latency` and a 24-hour SQL rollup in `latency24h`; `/api/admin?resource=latency&hours=24` exposes the same with a selectable window (up to 168 hours).
- **Backups**: Neon keeps a point-in-time restore window on paid plans. For an off-site copy, `.github/workflows/backup.yml` runs `pg_dump --format=custom` nightly and uploads the dump as a 30-day artifact (set the `DATABASE_URL` repository secret; install `postgresql-client` on self-hosted runners). See `scripts/backup-db.sh`.
- **Rollback**: `.github/workflows/rollback.yml` (manual dispatch) promotes a previous Vercel deployment with `vercel rollback <deployment-url>` and then checks `/api/health`; `scripts/rollback.sh` runs the same steps locally. Use it within minutes when a bad deploy reaches production; the Vercel dashboard "Promote to Production" on the previous deployment is the zero-tooling fallback.

Copy `.env.example` to `.env.local` for local testing. Without a mail provider the
scanner still works — visitors still get their full report — but no code can be
emailed, lead alerts are skipped, and a warning is written to the function logs.

`GET /api/health` reports which pieces are configured as booleans only (never the
keys or addresses themselves): `{ ok, mail: { brevo, resend, leadsEmail, keyValid,
senderConfigured, senderVerified }, verifySecret, commit, latency, latency24h,
checkout, webhook, jobs, redis }`. `checkout`, `webhook`, `jobs` and `redis` are
configuration booleans (Razorpay keys, webhook secret, `CRON_SECRET`/`ADMIN_SECRET`,
Upstash REST pair). `keyValid` and
`senderVerified` come from asking Brevo - `senderVerified: false` means the address
in `BREVO_FROM` is not a verified sender, which is why a code would not send.

### Troubleshooting: the verification code never arrives

1. Open `/api/health` first - it answers most of this without logs.
2. `mail.brevo` and `mail.resend` both `false`: no provider is configured.
3. `keyValid: false`: the Brevo API key is wrong, revoked or lacks access.
4. `senderVerified: false`: Brevo does not recognize the address in `BREVO_FROM`.
   Verify it under Senders in the Brevo dashboard, then fix `BREVO_FROM` to match
   exactly (Brevo refuses to send from an unverified sender).
5. Everything `true` but still no email: check spam, and the Vercel function logs -
   the exact provider error is logged as `[verify] could not send code ...`.

## Honest-marketing rules used here

- No fake testimonials, fake logos, or invented certifications.
- Connector cards show their real state (available vs planned vs coming soon).
- Demo pages are labeled “Demo workspace” with a sample-data notice, and every finding is fictional Acme Retail data.
