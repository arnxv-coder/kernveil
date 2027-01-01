# Phase 0 Remediation Design — kernscan

**Status:** Design-only deliverable. No application file was modified to produce this document. No test, build, lint, migration, or scan was executed for this revision; every "Required tests" list and "Acceptance criteria" entry below describes what a future implementation must satisfy and verify. Code-line citations were re-read on branch `phase-1-evidence-engine` at `b00b5bc` while writing this file.

**Baseline branch:** `phase-1-evidence-engine` (`b00b5bc`), not approved for merge. `main` is at `c016314`.

**Scope:** Remediation of the Phase 1 audit, including findings tenant isolation, full-scan authorization, ownership-token security, database/schema consistency, finding lifecycle, CWE mapping, API/docs consistency, and Node/Python scanner parity.

---

## Confirmed current-code baseline

These facts were read directly from the branch while writing this document. Each is a starting point for a correction, not a claim about runtime behavior beyond what the code shows.

| Area | Confirmed fact | Location |
|---|---|---|
| Findings read path | `GET /api/findings` requires a session, then lists/get/updates findings with no `user_id` filter | `api/findings.js:38-108` |
| Findings store queries | `listFindings`, `getFinding(id)`, `updateFindingLifecycle(id)`, `recordVerification(findingId)` take no owner | `api/_lib/findings.js:243-347` |
| Findings dedupe | `saveFindings` dedupes by `asset` + `rule` globally across all users, one row per asset/rule | `api/_lib/findings.js:160-166` |
| Findings identity | Findings insert takes only `scan_id`, `asset`, `rule`, … — no `user_id` | `api/_lib/findings.js:205-229` |
| Verifications | `finding_verifications` rows are keyed by `finding_id`/`scan_id`, no owner | `api/_lib/schema.js:98-108`, `api/_lib/findings.js:324-336` |
| Ownership token | Random UUID-derived token, not persisted, not bound to user or host; TTL constant is declared but never enforced | `api/_lib/ownership.js:15,24-31` |
| Ownership check | TXT match uses `data.includes(token) \|\| data === token` (substring match) | `api/_lib/ownership.js:64-67` |
| Full-scan gate | Full report requires verified email **and** ownership token; standard/premium/deep previews do not gate on ownership except the full report | `api/scan.js:294-318` |
| Quota identity | Advanced quota key is `email:<verified email>` or `ip:<client IP>`; no `user_id` | `api/scan.js:242-253` |
| TLS inspection | `rejectUnauthorized: false`; certificate state inspected manually after handshake | `api/_lib/tls.js:56-57` |
| SSRF DNS | `resolvePublicHost` rejects when any address is blocked, but the fetch separately re-resolves; comment names the TOCTOU residual risk | `api/_lib/scanCore.js:140-154` |
| Schema split | `db/schema.sql` defines `scans, leads, rate_limits, subscribers, users, sessions, vitals`; `findings`, `finding_verifications`, `schema_migrations` exist only in `api/_lib/schema.js` | `db/schema.sql:4-76`, `api/_lib/schema.js:15-141` |
| Schema duplication note | `db/schema.sql` currently defines `users` and `sessions` once each; the AGENTS.md "4× duplication" note is stale for this branch | `db/schema.sql:50-76` |
| Migration runner | `scripts/db-migrate.mjs` splits `db/schema.sql` on `;` and runs each statement; no version gate, no transaction | `scripts/db-migrate.mjs:11-21` |
| Endpoints | 12 top-level `api/*.js` files: admin, auth, checkout, findings, health, jobs, ownership, quota, razorpay-webhook, scan, verify, vitals | `api/*.js` |
| CWE map | `http-methods`, `redirect-chain`, `subdomains` map to literal `"CWE-..."`; `dmarc/spf/dkim/mx` all map to `CWE-352` | `api/_lib/findings.js:57-71` |
| Scanner packages | Node `packages/kernscan/src/codeScan.js` (959 lines) and Python `packages/kernscan-python/kernscan/code_scan.py` (894 lines) are separate implementations | `packages/kernscan/src/codeScan.js`, `packages/kernscan-python/kernscan/code_scan.py` |

---

## 1. Scanner scoring and coverage

### 1.1 Root cause

Score and coverage are derived from the checks that happen to execute. A check that is omitted, unknown, or errors out can disappear from the denominator and make the result look better than the scanner's required catalogue. Coverage can describe the same subset as the score instead of the whole required set. The current result also has no explicit version marker tying a stored score to the algorithm that produced it.

### 1.2 Confirmed current-code facts

- `api/scan.js:362-363` forwards `result.coverage` and `result.complete`; the report also carries `score`, `grade`, `totals`, and `checks`.
- `api/_lib/scanCore.js` exports `scanHost` and `toPreview` (`1538`, `1633`); there is no exported versioned check catalogue or `scoring_version` constant in its export list.
- Findings only store fail/warn checks (`api/_lib/findings.js:156`); pass/unknown checks exist only in the scan payload.

### 1.3 Proposed correction

1. Introduce a versioned scanner catalogue exported from one module per runtime and checked into the repo (`api/_lib/scoringCatalogue.js` for the server scanner, mirrored in both code-scanner packages). Each catalogue row has:
   - `check_id` (stable string, equal to the current `rule` value where one exists)
   - `max_weight` (positive integer)
   - `applicable_depths` (`standard`, `premium`, `deep`)
   - `required_for_depth` (boolean)
   - `scoring_version` (catalogue version string, e.g. `2026-12-30-v1`)
2. Every check result carries `check_id`, `status`, `penalty`, and `evidence`. Allowed statuses: `pass`, `fail`, `warn`, `not_applicable`, `error`, `not_evaluated`. `penalty` is clamped to `[0, max_weight]`.
3. Required checks that are `error` or `not_evaluated` count in the coverage denominator but not in the score numerator. `not_applicable` is excluded only by explicit catalogue metadata, never by scanner omission.
4. Scoring formulas:
   - `evaluated_weight = Σ max_weight` for checks with status in `{pass, fail, warn}` that are applicable to the requested depth.
   - `evaluated_penalty = Σ penalty` for those checks.
   - `raw_score = 100 * (1 - evaluated_penalty / evaluated_weight)` when `evaluated_weight > 0`; otherwise no numeric score.
   - `required_weight = Σ max_weight` for applicable checks with `required_for_depth = true`.
   - `coverage = evaluated_weight_required / required_weight`.
5. Unknown rule IDs are never in either denominator. They are returned as `unrecognized` diagnostics on the scan result and must not raise the score.
6. Grade is withheld (null) when required coverage is below 100%; the numeric score is labelled `partial`. A complete grade is only possible with full required coverage.
7. Store `scoring_version` alongside `score`, `grade`, `coverage`, and `complete` on each saved scan. Old rows keep their old version; they are not reinterpreted under the new algorithm.
8. Node and Python scanners consume the same catalogue data and the same golden fixtures.

### 1.4 Affected and new files

- Modify: `api/_lib/scanCore.js` (scoring and coverage computation, result shape), `api/scan.js` (pass through versioned scoring fields), `api/_lib/store.js` (`saveScan` persists new columns), `api/_lib/schema.js` and `db/schema.sql` (columns), `packages/kernscan/src/codeScan.js`, `packages/kernscan-python/kernscan/code_scan.py` (same catalogue and formulas).
- New: `api/_lib/scoringCatalogue.js`, shared catalogue/fixtures under `tests/fixtures/scoring/`, `tests/scoring.test.js` (or per-package tests).
- Sync: `scripts/sync-scanner-pkg.mjs` if the catalogue is copied into packages.

### 1.5 API and database changes

- API response adds `scoringVersion`, `coverage`, `complete` (already present), and per-check `check_id`/`status`/`penalty`. Existing fields remain.
- `scans` table adds `scoring_version text`, `coverage numeric`, `complete boolean`, with defaults null so old rows are readable.

### 1.6 Security and compatibility implications

- A failing or missing check can no longer silently disappear and improve the score.
- Old stored scans are not re-scored; consumers must key on `scoring_version`.
- Additive response fields keep the current frontend working; the grade may become `null`/`partial` for scans that previously showed a grade on incomplete coverage.

### 1.7 Required tests

All pass; all fail; one failed check; missing required check; unknown rule ID; error status; `not_applicable`; penalty clamped above `max_weight` and below 0; zero applicable weight; duplicate `check_id` in catalogue (must fail load); deterministic ordering; same result for every depth; byte-equivalent normalized score/coverage JSON for Node and Python on shared golden fixtures.

### 1.8 Acceptance criteria

- Removing a required check from the result set never increases coverage or yields a complete grade.
- An unknown check ID never changes score or coverage.
- Every result entry is traceable to a catalogue row or explicitly marked `unrecognized`.
- Node and Python produce identical normalized scoring JSON on all golden fixtures.
- Stored scans carry the `scoring_version` that produced them.

### 1.9 Migration and rollback

Additive columns only. Rollback stops writing new columns; old rows unaffected. No down migration needed. Do not delete the new columns during rollback.

---

## 2. TLS trust-chain, hostname validation, and safe DNS

### 2.1 Root cause

Outbound verification is permissive in two places. TLS inspection disables verification (`rejectUnauthorized: false`) and inspects the socket after the handshake instead of letting Node validate the chain and hostname. DNS is resolved once for the public-address check and then resolved again implicitly for the actual fetch, leaving a time-of-check/time-of-use window (documented in the source comment) that a redirect or a rebinding resolver can exploit.

### 2.2 Confirmed current-code facts

- `api/_lib/tls.js:56-57`: `tls.connect` is called with `servername: host` and `rejectUnauthorized: false`; the comment says validity is inspected manually.
- `api/_lib/scanCore.js:140-154`: `resolvePublicHost` resolves all addresses and blocks if any is private, but a comment at `151` states DNS can change between that lookup and the fetch.
- `api/_lib/scanCore.js:52`: `isBlockedAddress` is the single private-range predicate used by the resolver path.

### 2.3 Proposed correction

1. Resolve every hostname with `dns.lookup(host, { all: true, verbatim: true })`. Reject the destination if **any** resolved address is non-public: loopback, link-local, private (RFC 1918), carrier-grade NAT, multicast, reserved, unique-local (fc00::/7), unspecified, broadcast, or IPv4-mapped IPv6 that resolves into any blocked range.
2. Pin the validated address for the actual connection: pass a custom `lookup` to the HTTP/TLS socket that returns only the validated address(es), while SNI and certificate verification continue to use the original hostname.
3. Use `tls.connect` with `rejectUnauthorized: true`, explicit `servername`, and Node's built-in `checkServerIdentity`. Never use `NODE_TLS_REJECT_UNAUTHORIZED=0` or `rejectUnauthorized: false` anywhere in production paths.
4. Read and return `authorized`, `authorizationError`, certificate subject/SAN, issuer, validity dates, and chain information only after a real handshake. A failed handshake is a failed `tls-certificate` check, never "valid".
5. Normalize hosts: lowercase, IDNA/punycode conversion, trailing-dot removal, IP-literal detection. Compare the certificate against the normalized hostname, never a substring.
6. Apply the same validation to every redirect hop and every subdomain discovered by scanning. Cap redirect count (e.g. 10), allowed schemes (http/https), and response bytes (existing `MAX_BODY_BYTES` via `readCapped`). Do not forward credentials across origins.
7. Distinct evidence states: DNS failure, mixed public/private answers, connection timeout, chain failure, hostname mismatch, expired certificate. Do not collapse them into a single "error".
8. Do not cache an address from one scan operation into another; revalidate on every new request. Within one scan, use the pinned address for all operations on that hostname.

### 2.4 Affected and new files

- Modify: `api/_lib/tls.js` (real verification, chain evidence), `api/_lib/scanCore.js` (`resolvePublicHost` to pin addresses; fetch/probe/DNS helper paths; redirect handling; subdomain probing at `1407-1421`; HTTPS enforcement and redirect-chain checks).
- New: a small shared helper `api/_lib/safeFetch.js` (or exported from `scanCore.js`) used by every outbound HTTP/TLS/DNS probe, so no check can bypass validation.
- Tests: `tests/tls.test.js`, `tests/ssrf.test.js` (or extend `tests/api-scan.test.js`).

### 2.5 API and database changes

None required. Evidence summaries are stored in the existing `checks`/`evidence` JSON; do not persist raw certificate blobs containing unrelated personal data.

### 2.6 Security implications

- Closes SSRF through DNS rebinding, redirects, IPv6, IPv4-mapped addresses, and alternate address families.
- Removes false "valid TLS" results from disabled verification.
- Fail-closed: any non-public answer blocks the destination.

### 2.7 Compatibility implications

Hosts with mixed public/private DNS, invalid or expired certificates, long redirect chains, and unusual ports may now fail where they previously appeared to pass. That is intended. Existing scanner tests that stub network calls may need updated stubs (not assertions relaxed).

### 2.8 Required tests

Trusted chain; untrusted chain; expired certificate; wrong hostname; wildcard SAN match; IP literal; IDNA hostname; empty certificate; private IPv4 and IPv6; IPv4-mapped IPv6; mixed public/private DNS; redirect to private address; simulated DNS rebinding (two lookups returning different answers); connection timeout; redirect loop; redirect limit; oversized body.

### 2.9 Acceptance criteria

- No scan may connect to a non-public address after resolution, including through redirects.
- A valid chain with mismatched hostname is rejected; a matching hostname with an untrusted chain is rejected.
- No production code path sets `rejectUnauthorized: false` or disables TLS verification.
- Evidence never reports success after a failed handshake.
- Every outbound probe goes through the shared validated-fetch helper.

### 2.10 Migration and rollback

No schema change. Rollback is a code revert only; no data migration.

---

## 3. Findings ownership, tenant isolation, legacy migration, and rollback

### 3.1 Root cause

Findings and their child records have no owner column. They are identified by finding ID, asset, and rule. Deduplication is global (`asset + rule`), so two users scanning the same host merge into one finding. The API checks that a session exists but does not prove that the record belongs to that session. Rolling back the schema by dropping ownership columns would recreate this state.

### 3.2 Confirmed current-code facts

- `api/findings.js:38-108`: session required; `getFinding(id)`, `listFindings({asset, state})`, `updateFindingLifecycle(id, …)` called with no owner.
- `api/_lib/findings.js:160-166`: existing finding selected by `asset = $1 and rule = $2` only.
- `api/_lib/findings.js:246-280`: list/get queries have no owner predicate; `where id = $1` alone.
- `api/_lib/findings.js:294-301`: lifecycle update `where id = $2` alone.
- `api/_lib/findings.js:323-344`: verification insert and resolution update keyed by `finding_id` only.
- `api/_lib/schema.js:59-116`: `findings` and `finding_verifications` have no `user_id`; no unique constraint for dedupe.

### 3.3 Proposed correction

**Tenant key.**

- Add `user_id uuid not null references users(id) on delete cascade` to `findings`, `finding_verifications`, `finding_events` (new), and `scans` (nullable for legacy rows, non-null for new writes).
- Findings expose a unique key `(id, user_id)`. `finding_verifications` and `finding_events` reference `(finding_id, user_id)` via composite foreign key to `findings(id, user_id)`, making it impossible to attach a child row to another user's finding.

**Scoped deduplication.**

- Replace global dedupe with a per-user unique key: `unique (user_id, asset, rule, fingerprint)` where `fingerprint` is a stable hash of the rule identity inputs (default: `asset + rule`; for checks that can occur at multiple locations, include a normalized location).
- `saveFindings` becomes one atomic `insert … on conflict (user_id, asset, rule, fingerprint) do update …` per check, or a single transaction. Concurrent scans for the same user yield one logical finding; different users never collide.

**Every operation is owner-scoped.**

- Repository functions take an explicit authenticated `userId`: `listFindings(userId, …)`, `getFinding(userId, id)`, `updateFindingLifecycle(userId, id, …)`, `recordVerification(userId, …)`, `saveFindings(userId, scanId, …)`, `addFindingEvent(userId, …)`.
- A missing `userId` is a programming error (throw / 500), never an optional filter, never "all rows".
- API handlers derive `userId` only from `sessionUser(req)` and pass it down. Request parameters may not supply a `user_id`.
- Update paths use `where id = $1 and user_id = $2` and return zero rows as 404, not as a silent update.

**Defense in depth: Row-Level Security (RLS).**

- Enable RLS and `force row level security` on `findings`, `finding_verifications`, `finding_events`, and tenant-owned `scans`.
- The runtime connects as a **separate non-owner database role** (`kernscan_app`) that does not own the tables and cannot bypass RLS. The migration/owner role (`DATABASE_URL` used by `db-migrate`) is never used by the API runtime; the runtime uses `DATABASE_URL_APP` (new env var) when configured.
- Policies use a transaction-local setting: every tenant-scoped query runs inside a transaction that first executes `select set_config('app.user_id', $1, true)`. `true` makes it transaction-local, so it cannot leak across pooled connections. Policy: `using (user_id = current_setting('app.user_id', true)::uuid) with check (user_id = current_setting('app.user_id', true)::uuid)`. With no setting, `current_setting(..., true)` returns null, and `user_id = null` is never true → legacy rows and unscoped queries return zero rows.
- Connection-pool safety: `set_config(..., true)` is only valid inside an explicit transaction; the app helper wraps every scoped query in `begin … set_config … query … commit` using a dedicated client from the pool (not a global session variable). A test must prove a subsequent transaction on the same pooled client without `set_config` sees zero rows.
- The non-owner role needs only `select, insert, update, delete` on tenant tables and `select` on reference tables; it must not have `bypassrls`, table ownership, or `alter`/`drop` privileges.
- If `DATABASE_URL_APP` is not configured, the app still applies application-layer `user_id` predicates, but the deployment is considered non-compliant and health should report `rls: "disabled"` (see D1).

**Legacy-data migration (non-destructive).**

1. Before adding `not null`, create `findings_legacy_archive`, `finding_verifications_legacy_archive`, `scans_legacy_archive` with `like` structure plus `archived_at`.
2. Move every `findings` row with `user_id is null` (all existing rows) into `findings_legacy_archive` and delete only those moved rows from `findings`. Same for `finding_verifications` whose parent was moved, and for `scans` with null `user_id`.
3. Archive tables stay owned by the migration role, have RLS enabled with no policies (so the app role can never read them), and are readable only by the owner role for support/audit.
4. Retention: keep archives 90 days after cutover, then purge in a scheduled job (see D4). Purge is an explicit, separate statement, not part of rollback.
5. Only after the archive step do we add `not null` constraints and composite foreign keys to the live tables.

**Rollback strategy (forward-only).**

- The down migration **must not** drop `user_id`, composite keys, or RLS. Rollback of the application never restores the unscoped API.
- Because old application code calls `getFinding(id)`, `listFindings()`, etc. without an owner predicate, the rollback fence is the database itself: RLS with the non-owner role makes those old queries return zero rows for tenant tables when `app.user_id` is not set. Old code tolerating extra columns is irrelevant; the database prevents cross-user reads.
- `kernscan_app` role is a prerequisite of the cutover, not an optional add-on. It is created and granted before the RLS-enabled schema goes live. Dropping the role is prohibited while tenant tables exist.
- Emergency rollback path: revert the application deployment to the previous build, keep the schema and the non-owner role. Old app code sees an empty/empty-writable error surface for findings rather than other users' data; findings UI degrades to "no findings" instead of leaking. If a previous build writes findings without `user_id`, the `not null` constraint rejects the write; that is acceptable fail-closed behavior. Do not add a default-owner fallback.
- Archive tables are never dropped during rollback.

### 3.4 Affected and new files

- Modify: `api/findings.js`, `api/_lib/findings.js`, `api/scan.js` (pass `userId` when a signed-in user scans), `api/_lib/store.js` (`saveScan` accepts `userId`), `api/_lib/schema.js`, `db/schema.sql`, `api/_lib/db.js` (app role connection + scoped transaction helper `withUser`).
- New: `api/_lib/tenantDb.js` (`withUser(userId, fn)` opening a transaction and setting `app.user_id`), `db/migrations/2026-12-30-01-findings-ownership.sql` (or numbered statements in `db/schema.sql` per existing convention), `scripts/verify-rls.mjs` (checks role flags and policies).
- Tests: `tests/findings-isolation.test.js`, `tests/tenant-db.test.js`.

### 3.5 API and database changes

- No API shape change; `GET /api/findings?id=<other user id>` now returns 404, list returns only the caller's rows.
- DB: `user_id` columns, composite unique key, composite FKs, RLS policies, archive tables, new non-owner role.

### 3.6 Security implications

- Two signed-in users scanning the same host no longer see or mutate each other's findings, verifications, or events.
- A guessed finding UUID yields 404, never another tenant's row.
- RLS prevents a code path that forgets `user_id` from reading other tenants, including after an application rollback.

### 3.7 Compatibility implications

- Existing findings become inaccessible through the app and are retained in archive tables.
- Any script or admin page that lists findings without an owner must be updated to use the owner role or an explicit admin path.

### 3.8 Required tests

Cross-user `GET` by id → 404; cross-user list excludes other rows; cross-user lifecycle update → 404; cross-user verification insert → rejected by FK/RLS; concurrent `saveFindings` for same user → one row; concurrent `saveFindings` for two users, same host/rule → two rows; RLS with no `app.user_id` → zero rows; pooled-client reuse test proves `set_config(..., true)` does not leak; app role lacks `bypassrls` and table ownership; archive migration moves all legacy rows and live tables have zero null owners; legacy archive unreadable by app role; rollback simulation (old unscoped query under app role) returns zero rows.

### 3.9 Acceptance criteria

- Every findings/verification/event query has `user_id` in its predicate and executes under the transaction-local RLS context.
- Two users scanning the same host each get independent findings; neither can read or change the other's.
- `findings` has zero rows with null `user_id` after migration; `not null` enforced.
- The runtime role cannot read archived legacy rows.
- A simulated rollback to unscoped queries returns zero rows under the runtime role.

### 3.10 Migration and rollback

> **Superseded in full — see §A.7 items 14, 22, 26 and §C.1/§C.2.** The definitive order is: additive expansion and non-DML role provisioning; tenant-aware runtime switch to `kernscan_app` with old owner-backed deployments retired and privileged sessions terminated; then `0006` ownership constraints and `0007` RLS plus tenant DML. Do not execute the historical forward sequence below.

Forward: create archive tables → move legacy rows → add columns → backfill nothing (new rows only) → set `not null` → add constraints → enable/force RLS → create non-owner role and grants → switch runtime to `DATABASE_URL_APP`. Rollback: application revert only; schema, role, policies and archive tables remain. Data loss: none; archive purge is a separate scheduled decision (D4).

---

## 4. Full-scan authorization architecture

### 4.1 Root cause

The current gate is a single mixed condition: a full report requires a verified email *and* a valid ownership token (`api/scan.js:297-318`). This couples two unrelated proofs (control of an email address and control of a domain), and the ownership token itself is not bound to a user or host (see Section 5). Anonymous previews are cached and can be re-submitted; the design must make sure a preview's cached content can never be promoted into authenticated findings or a saved scan without a fresh, authorized scan.

### 4.2 Confirmed current-code facts

- `api/scan.js:297`: `wantsFull = Boolean(verifiedEmail)`.
- `api/scan.js:299-309`: ownership checked only when `verifiedEmail && ownershipToken`.
- `api/scan.js:311-318`: returns 401 `needsOwnership` with `txtName`.
- `api/scan.js:280-292`: standard preview for unverified callers is served from cache (`scan:v1:preview:<host>`, 120 s TTL).
- `api/scan.js:331-340`: unverified callers get `preview` only, gated.
- `api/scan.js:344-352, 393-397`: findings saved from the scan result when a full report is produced.
- `api/scan.js:242-253`: quota identity is `email:<email>` or `ip:<ip>`.

### 4.3 Depth and feature authorization matrix

| Depth / feature | Anonymous (no session) | Signed-in, no grant | Signed-in, active grant for host | Notes |
|---|---|---|---|---|
| Standard preview (score, issue count, redacted checks) | Allowed, rate-limited, cached 120 s | Allowed | Allowed | Public data only; never persisted as findings/scans |
| Premium preview (CORS/cookie/CSP review, extra paths, headers) | Not allowed — requires verified email **or** signed-in session | Not allowed — requires a grant | Allowed | Active probes against the host |
| Deep preview (discovery: subdomains, http-methods, redirect-chain, exposed-files) | Not allowed | Not allowed — requires a grant | Allowed | Highest network footprint |
| Full report (unredacted checks, evidence, remediation) | Not allowed | Not allowed | Allowed, emailed to the verified address | Requires grant + verified email for delivery |
| Findings persistence (create/update) | Never | Never | Allowed for the owning user | Requires `userId` + grant for the scanned host |
| Saved scan row | Preview rows not saved; full scans saved with `user_id` | — | Allowed | Saved rows carry `user_id` |
| Verified-email report delivery (no account) | Legacy workflow: verified email + suffix grant, report emailed, **no findings/scans persisted** | n/a | n/a | Preserved as far as possible; see 4.4 |

Rules:

- A **grant** means an active row in `domain_grants` for `(user_id, host)` created by successful ownership verification (Section 5). Grant lifetime is 24 hours and renewal requires a fresh TXT challenge (D3).
- "Signed-in" means a valid `kv_session` cookie or bearer token resolved by `sessionUser` (`api/_lib/session.js:63-75`).
- Standard preview remains anonymous and harmless: it does not perform active-probe checks beyond existing public lookups, is cached briefly, and is never used to create findings.
- Premium/deep requests without a session and grant fail closed before any outbound active probe.

### 4.4 Preserving the verified-email report workflow

The existing product flow — a visitor with no account proves an email address with a one-time code and receives the full report by email after proving domain ownership — is preserved as follows:

- Verified email alone no longer unlocks a full report; it only proves a delivery address. Domain ownership is always required for an active scan (premium/deep/full).
- A no-account visitor may still verify a single host by TXT challenge. The challenge row is keyed by the session/principal (D2 default: a short-lived anonymous principal token issued with the email verification, stored hashed in `ownership_challenges.principal_id`), and the resulting grant is attached to that principal, valid 24 hours for that host.
- The no-account report is delivered by email and returned inline on send failure (existing fallback at `api/scan.js:486-498`). It is **not** written to `findings`, `scans`, or `leads`-linked findings. Only `leads` continues to capture the report request (existing behavior).
- A no-account visitor who later signs up cannot claim old anonymous findings because none were persisted. They must rescan under their `user_id`.

### 4.5 Quota migration when identity moves from email to user_id

- Old key: `deep:email:<email>` or `deep:ip:<ip>` in `rate_limits`.
- New key: `deep:user:<user_id>` for signed-in users; `deep:anon:<principal>` for the no-account verified flow; `deep:ip:<ip>` only as a network-level safety cap.
- Cutover: for the first 7 days after deploy, on a signed-in request, compute usage as `max(used_user, used_email)` for the caller's verified email (if present) and email the old email key to the user? No: simply read both rows, use the larger count for gating, and write only the new user row. After the window expires, old keys are ignored.
- No double-counting: the gate checks both buckets and blocks if either is over limit during the transition; the new request increments only the user bucket.
- `rate_limits` rows are not migrated or deleted; the transition is read-only for old keys.

### 4.6 Anonymous preview reuse

- Cache entries are keyed by host and contain only the redacted preview payload (`api/scan.js:51-58, 282-291`). They never contain `checks` in full, evidence, or a scan id that can be attached to findings.
- A signed-in or granted request never reads the preview cache as its result. `previewCacheKey` is set only when `!verifiedEmail && depth === "standard"` (`api/scan.js:280`); after the redesign it is set only for anonymous standard previews.
- Converting a preview into findings or a saved scan is impossible by construction: only the full-report branch (grant + scan) calls `saveFindings`/`saveScan`, and it always performs a fresh scan.
- Tests must attempt to reuse a cached preview id/result in an authenticated findings request and get a 400/404, not a persisted finding.

### 4.7 Affected and new files

- Modify: `api/scan.js` (depth gate, principal resolution, quota keys, persistence branch), `api/_lib/deepQuota.js` (user-keyed quota, transition read), `api/_lib/plans.js` (identity helpers if needed), `api/_lib/store.js` (`saveScan` user id).
- New: `api/_lib/authorization.js` (pure policy function mapping `{ session, grant, depth }` to allow/deny), tests `tests/authorization.test.js`, `tests/quota-migration.test.js`.

### 4.8 API and database changes

- `POST /api/scan` accepts `ownershipToken` only as the challenge token to redeem (Section 5); an active grant alone authorizes future scans within its TTL without re-sending the TXT token.
- Response for a gated premium/deep request: `401`/`403` with `code: "OWNERSHIP_GRANT_REQUIRED"` and `host`, never partial check data.
- No new table beyond Section 5; `rate_limits` keys change by convention.

### 4.9 Security implications

- Anonymous users cannot trigger active probes (premium/deep) or persist findings.
- Verified email is no longer treated as domain ownership.
- Preview cache cannot be promoted into persisted state.
- Quota cannot be bypassed by changing identity from email to session during the transition (max of both buckets).

### 4.10 Compatibility implications

- Users who previously got a full report by verifying an email + pasting a suffix-matching token must now complete a real TXT challenge for the host.
- The visible UI flow (verify code → add TXT → get report) stays the same; only backend authorization changes.
- Anonymous premium/deep previews are no longer available; premium/deep require sign-in + grant.

### 4.11 Required tests

Matrix test for every depth × {anonymous, signed-in no grant, signed-in grant, expired grant, revoked grant, grant for another host}. Verified-email-only without grant → denied. No-account verified flow → report returned/emailed, zero rows in `findings`/`scans`. Quota: old email bucket over limit blocks new user request during transition; new requests increment only user key. Cached preview cannot create a finding. Grant for `www.example.com` does not authorize `api.example.com`.

### 4.12 Acceptance criteria

- Premium, deep, and full scans require an active grant for the exact normalized host; anonymous and signed-in-unverified callers never trigger them.
- No-account report workflow still delivers a report for a verified email + verified host, with no findings persisted.
- Quota transition blocks when either old or new bucket is over its limit; after 7 days only the new key is read.
- A preview cache hit never produces a finding or a saved scan.

### 4.13 Migration and rollback

Code-only for the policy; quota transition is read-compatible with existing `rate_limits` rows. Rollback: reverting the code re-exposes the old gate; therefore rollback is blocked until D2 is approved and the new gate is deployed behind a flag (`SCAN_AUTH_V2`) with default on; the flag must not default to the insecure path.

---

## 5. Ownership token and grant security

### 5.1 Root cause

The ownership token is generated from a truncated UUID (`api/_lib/ownership.js:24-31`), is not persisted, is not bound to a user or host, its declared TTL is never enforced (`15` declares 1 hour, nothing checks it), verification is a substring match (`data.includes(token)` at `66`, so a one-character token matches almost any TXT record), and there is no "one-time" property. The scan gate passes any caller-supplied token string to `verifyOwnership` without format validation.

### 5.2 Confirmed current-code facts

- `api/_lib/ownership.js:14-15`: `OWNERSHIP_TOKEN_TTL_SECONDS = 60 * 60`; no consumer enforces it.
- `api/_lib/ownership.js:24-31`: `issueOwnershipToken(host)` returns a random token; not stored anywhere; no user binding.
- `api/_lib/ownership.js:41-77`: `verifyOwnership(host, token)` queries TXT at `_kernscan-verify.<host>` and matches with `includes`.
- `api/ownership.js:17-43` (read at header): POST issues/verifies; no session requirement seen in the route file header; exact body handling to be re-checked in implementation.
- `api/scan.js:198`: token taken from body and passed to `verifyOwnership` with no format check.

### 5.3 Proposed correction

**Challenge token.**

- Format: `ksv_` + 32 hex characters (128 bits of entropy from `crypto.randomBytes(16).toString("hex")`).
- Stored only as SHA-256 hex in `ownership_challenges` with columns: `id`, `user_id` (nullable for anonymous principal), `principal_id` (hash of an anonymous principal token when no account), `host` (normalized), `token_hash` (unique), `txt_name` (`_kernscan-verify.<host>`), `expires_at` (`now() + 15 minutes`), `consumed_at`, `created_at`, `attempt_count`.
- Issued by `POST /api/ownership` `{ action: "issue", host }`; requires a signed-in session or a verified-email proof from the same request/principal. One active (unconsumed, unexpired) challenge per `(owner identity, host)`; re-issue replaces the old row or returns the existing unexpired one.
- Verification: `POST /api/ownership` `{ action: "verify", host, token }`. Format check first: `^ksv_[0-9a-f]{32}$`. Look up by `token_hash = sha256(token)`; must exist, match normalized host, match owner identity, be unconsumed, and `expires_at > now()`. Increment `attempt_count` on every attempt; lock the challenge after 10 attempts.
- DNS check: query TXT at `_kernscan-verify.<host>`, unquote each record, strip surrounding quotes, and compare **exact equality** to the token. No substring matching. Any record equal to the token satisfies it.
- On success: set `consumed_at = now()` in the same transaction that creates the grant. Replay of the same token fails.
- Rate limit issue and verify with `hitLimit` (`api/_lib/store.js:100-117`): per user/principal and per IP.

**Grant.**

- Table `domain_grants`: `id`, `user_id` (nullable for anonymous principal), `principal_id`, `host` (normalized), `granted_at`, `expires_at` (24 hours), `last_dns_check_at`, `revoked_at`, `revoked_reason`, `txt_name`, `token_hash`, unique active grant per `(user_id or principal_id, host)`.
- Grant creation requires a consumed challenge; grant TTL 24 hours from verification (D3).
- Authorization check for a scan: active grant exists for `(current user/principal, normalized host)` with `revoked_at is null and expires_at > now()`. No token is re-submitted on scans.
- Renewal: a new challenge + fresh DNS verification creates a new grant (or extends an existing one after DNS check). Renewal is the only way to keep scanning past 24 hours.

**Expiration, revocation, DNS disappearance.**

- Expiry is enforced in every authorization query by `expires_at > now()`; expired grants are retained for audit, never deleted immediately.
- Revocation: a signed-in user may revoke their own grant (`POST /api/ownership` `{ action: "revoke", host }`); revocation sets `revoked_at` immediately and blocks the next scan. This is the primary kill switch for DNS records the user removes.
- DNS disappearance after verification: a successful verification does not require DNS to stay present for the rest of the TTL; the grant stays valid until `expires_at` (24 hours). At renewal a fresh TXT challenge is required; if the record is gone, renewal fails and the grant expires at its TTL. No retroactive finding deletion.
- Optional active recheck: a scheduled job (or lazy check on scan use) re-queries TXT at most once per hour and records `last_dns_check_at`; a missing record marks the grant `dns_stale = true` and blocks renewal but does not shorten the 24-hour TTL by itself. This avoids DNS flapping breaking an active scan while bounding trust to 24 hours.

**Multiple accounts for the same domain.**

- Grants are per `(user_id, host)`. Multiple accounts may each verify the same host with their own challenge token and obtain independent grants; verification does not "claim" a host exclusively. This is legitimate (agency, shared infra, security team).
- Rate limits cap challenges per account per host. The audit trail (`finding_events`/`domain_grants`) records who verified what and when.

**Subdomains.**

- A grant is for the exact normalized host. `example.com` does **not** authorize `api.example.com` or `www.example.com`. Each host needs its own TXT record `_kernscan-verify.<host>` and its own grant.
- Exception considered and rejected for Phase 0: parent-to-subdomain inheritance is a larger trust decision (a parent TXT grants the whole tree, including defunct subdomains taken over by others). It is recorded as a possible future opt-in if the product demands it.
- Host normalization: lowercase, punycode, trailing dot stripped, reject wildcards, IP literals, and public suffixes that are not registrable domains (e.g. bare `com`). Reuse `normalizeHost` from `scanCore.js:24`.

**Host canonicalization across scan and grant.**

- The host used to look up the grant and the host passed to `scanHost` must be the same normalized string. Redirects to other hosts do not carry grant authority; a redirect target's active checks use the original host's grant only for the initial origin, and each discovered subdomain probe is limited to public lookups unless the user also holds a grant for that subdomain (deep discovery's `COMMON_SUBDOMAINS` probes are standard public DNS/HTTP checks and do not require per-subdomain grants; they do not create findings for those subdomains without a grant — see Section 4).

### 5.4 Affected and new files

- Modify: `api/_lib/ownership.js` (token format, hashing, expiry, exact matching, grant functions), `api/ownership.js` (session/principal requirement, actions `issue`/`verify`/`revoke`, rate limits), `api/scan.js` (grant-based authorization instead of per-request TXT check), `api/_lib/schema.js` and `db/schema.sql` (new tables/indexes).
- New: `db/migrations/…-ownership-grants.sql`; tests `tests/ownership.test.js`, `tests/ownership-grants.test.js`.

### 5.5 API and database changes

- `POST /api/ownership`:
  - `{ action: "issue", host }` → `{ token, txtName, expiresAt, ttlSeconds: 900 }`; requires session or verified-email principal.
  - `{ action: "verify", host, token }` → `{ verified: true, grant: { host, expiresAt } }` or `{ verified: false, reason, attemptsLeft }`.
  - `{ action: "revoke", host }` → `{ revoked: true }`.
- `POST /api/scan` no longer re-verifies a token per scan; it checks `domain_grants`. A one-time `ownershipToken` may still be accepted to redeem a challenge inline, but it must pass the same format/lookup/exact-match rules.
- New tables: `ownership_challenges`, `domain_grants`, with indexes on `(token_hash)`, `(user_id, host)`, `(expires_at)`, `(principal_id, host)`.

### 5.6 Security implications

- Tokens are unguessable (128-bit), single-use, short-lived (15 min), hashed at rest, bound to owner + host, and require an exact TXT match.
- A caller cannot re-use another user's verification or paste an arbitrary string.
- Grants expire in 24 hours and can be revoked immediately by the owner.
- DNS removal stops renewal; trust is bounded by the grant TTL.

### 5.7 Compatibility implications

- The old inline `{ email, code, ownershipToken }` flow still works if `ownershipToken` is a valid unconsumed challenge token for that host; otherwise it returns the new `needsOwnership` response with instructions.
- Existing tokens (24-hex, not stored) are rejected; users re-verify once.

### 5.8 Required tests

Token format accepted/rejected (short, uppercase, non-hex, wrong prefix); issue requires session; verify requires matching user/principal + host; expired challenge rejected; consumed challenge replay rejected; 11th attempt locked; substring TXT (`ksv_abc…` embedded in a longer record) does **not** verify; quoted TXT records with exact token verify; reclaim after grant expiry with fresh challenge; grant exact host only (`example.com` grant does not authorize `www.example.com` or `api.example.com`); two accounts verify the same host independently; revoke blocks next scan immediately; DNS removed after verification → still valid until expiry, renewal fails; rate limits on issue and verify.

### 5.9 Acceptance criteria

- Every verification requires a challenge row matching token hash, owner identity, host, unconsumed, unexpired, and exact TXT equality.
- Token is `ksv_` + 32 hex, stored only as SHA-256, TTL 15 minutes, one-time.
- Grants are per `(user, host)`, expire in 24 hours, support revocation, and authorize scans only for the exact normalized host.
- No code path treats a TXT substring match or an unvalidated token string as verified.

### 5.10 Migration and rollback

New tables only; no destructive change to existing tables. Rollback keeps the tables (old code never writes them) but old code's per-request verification would again accept arbitrary strings — therefore the rollback fence is the scan gate: `SCAN_AUTH_V2` must remain on, and the old token path must be removed, not toggled back. See Section 3 rollback rules.

---

## 6. Database schema and migration consistency

### 6.1 Root cause

The schema is defined in two places that have drifted: `db/schema.sql` (run by `npm run db:migrate`) and `api/_lib/schema.js` (`ensureStoreSchema`, run lazily by every store function). `findings`, `finding_verifications`, and `schema_migrations` exist only in `schema.js`; a fresh database migrated with `db/schema.sql` alone has no findings tables until the first request triggers `ensureStoreSchema`. The migration runner splits on `;`, has no transaction, no ordering guarantee beyond file order, and no rollback ledger. `ensureStoreSchema` runs idempotent DDL from the application role, which conflicts with the Section 3 rule that the runtime role must not own tables.

### 6.2 Confirmed current-code facts

- `db/schema.sql` tables: `scans` (`4`), `leads` (`17`), `rate_limits` (`33`), `subscribers` (`41`), `users` (`50`), `sessions` (`65`), `vitals` (`76`). No `findings`, `finding_verifications`, `schema_migrations`.
- `api/_lib/schema.js:15-141`: defines `scans`, `leads`, `rate_limits`, `subscribers`, `vitals`, `findings`, `finding_verifications`, `schema_migrations`, plus indexes and version-insert rows (`123-124`).
- `api/_lib/schema.js:147-166`: `ensureStoreSchema` runs all statements once per warm instance; a failure resets and retries.
- `scripts/db-migrate.mjs:11-21`: reads `db/schema.sql`, splits on `;`, executes sequentially, no transaction.
- `db/schema.sql` defines `users` and `sessions` once each (the AGENTS.md "4× duplication" note is stale).

### 6.3 Proposed correction

1. **Single source of truth for schema:** `db/schema.sql` owns the full live schema. `api/_lib/schema.js` stops issuing DDL in production; it may keep a development-only compatibility check that compares `information_schema` against a manifest and logs a warning, or be removed entirely. Runtime never creates or alters tables. The non-owner runtime role has no DDL privileges, making drift impossible to mask.
2. **Versioned migrations:** move to `db/migrations/NNNN_description.sql` files applied in order by `scripts/db-migrate.mjs`, each wrapped in `begin … commit` by the runner, with a `schema_migrations (version text primary key, applied_at, checksum)` ledger. The runner records each file's version and SHA-256 checksum; it refuses to run if an already-applied file's checksum changed (no editing history). `db/schema.sql` becomes either the initial baseline `0001_init.sql` or is generated from migrations and checked in for reference.
3. **Consolidate duplicated definitions:** the `TABLES`/`INDEXES` in `api/_lib/schema.js` that duplicate `db/schema.sql` are deleted after the baseline migration contains them; findings/verifications/migrations become `0002_findings.sql`, and Section 3/5 add `0003_ownership.sql`, etc.
4. **Ordering and dependencies:** migration order is explicit by filename prefix; `users` before `sessions`; `scans` before `findings`; `findings` before `finding_verifications`; archive tables before `not null` constraints; RLS enable after policies exist; role grants after tables exist and after archive tables are created.
5. **Test manifest:** an exported `EXPECTED_SCHEMA` (tables → required columns/indexes) is asserted by `tests/schema.test.js` against a migrated test database (when `DATABASE_URL` is available) and against a static parse for CI without a database.
6. **Migration runner safety:** dry-run mode that prints statements; fails on the first error (already does); exit non-zero; logs each version. `scripts/rollback.sh` (exists) must be reviewed to ensure it never drops ownership/RLS objects (Section 3).

### 6.4 Affected and new files

> **Superseded — see §A.7 items 7, 18 and Appendix C.1.** The definitive sequence is seven files, `0001_init.sql` through `0007_rls_enforce.sql`, in §C.1; in particular, there is no `0004_rls.sql` and tenant DML is granted only with RLS in `0007`.

- Modify: `db/schema.sql` (baseline or generated), `api/_lib/schema.js` (remove DDL or reduce to a check), `scripts/db-migrate.mjs` (versioned runner, transaction, checksum, dry-run), `scripts/rollback.sh` (align with forward-only rule).
- New: `db/migrations/0001_init.sql`, `0002_findings.sql`, `0003_ownership.sql`, `0004_findings_ownership_expand.sql`, `0005_app_role_provision.sql`, `0006_findings_ownership_enforce.sql`, `0007_rls_enforce.sql`; `api/_lib/schemaManifest.js` (expected schema); tests `tests/schema.test.js`, `tests/migrations.test.js`.

### 6.5 API and database changes

- New ledger table `schema_migrations` in the baseline; all existing tables idempotently re-declared in `0001`/`0002`.
- `ensureStoreSchema` callers still work; it becomes a no-op/readiness check.

### 6.6 Security implications

- No runtime DDL means the app role cannot alter or drop tables and cannot `alter table … disable row level security` (it has no ownership).
- Checksum ledger prevents silent history edits.
- Migrations run only with the owner/migration credential.

### 6.7 Compatibility implications

- Existing databases already have tables from `schema.js`; baseline migrations use `if not exists`/idempotent `alter add column if not exists` so applying them to an existing DB does not fail.
- `npm run db:migrate` behavior changes from "run one file" to "apply pending migrations"; documented in README/AGENTS.

### 6.8 Required tests

Fresh empty DB → migrate → manifest matches; migrate twice → no-op; edited applied migration → checksum mismatch fails; failing migration rolls back its transaction; existing schema created by `schema.js` → baseline migrates cleanly; runtime role cannot create/alter tables; runtime role cannot disable RLS.

### 6.9 Acceptance criteria

- A fresh database migrated only with `npm run db:migrate` has every table/column/index the app reads.
- `api/_lib/schema.js` issues no DDL when `VERCEL` is set or `NODE_ENV=production`.
- Migration ledger records every applied version with checksum; re-running applies zero statements.

### 6.10 Migration and rollback

Forward: introduce ledger → baseline idempotent migration matching current DB → move findings tables into versioned migrations → remove runtime DDL. Rollback: migrations are forward-only; the runner refuses down migrations that drop tenant columns or RLS (Section 3). Restore-from-backup only for catastrophic failure, documented in `scripts/backup-db.sh`.

---

## 7. Finding lifecycle and verification

### 7.1 Root cause

Lifecycle updates accept any valid state from any other state with no transition table, so a caller can jump straight from `open` to `verified_fixed` without any verification record. `updateFindingLifecycle` is not owner-scoped (Section 3) and the `note` parameter is discarded (`_note = null`). Verification records are not tied to the user or the scan that produced them, and there is no rule for what counts as proof that a finding is fixed.

### 7.2 Confirmed current-code facts

- `api/findings.js:18-24`: valid states `open`, `fixed_pending_verification`, `verified_fixed`, `reopened`, `dismissed`.
- `api/findings.js:88-101`: any valid state accepted; no transition check; `note` passed through.
- `api/_lib/findings.js:172-178`: on re-detection, `verified_fixed` → `reopened`, `dismissed` stays `dismissed`; `api/_lib/findings.js:283-301` sets `state` and maybe `_note` is unused (parameter named `_note`).
- `api/_lib/findings.js:310-347`: `recordVerification` inserts into `finding_verifications` keyed by finding id and optionally runs `resolveVerification` on a scan (updates finding state when the rule passes again).
- `api/_lib/schema.js:98-108`: `finding_verifications` has no `user_id`.

### 7.3 Proposed correction

**State machine (per user and finding).**

| From | Allowed to | Trigger |
|---|---|---|
| `open` | `fixed_pending_verification`, `dismissed` | user action |
| `fixed_pending_verification` | `verified_fixed`, `reopened`, `dismissed` | scan resolution or user action |
| `verified_fixed` | `reopened` | scan detects the rule again (automatic) |
| `reopened` | `fixed_pending_verification`, `dismissed` | user action |
| `dismissed` | `open` (manual re-open only) | user action; automatic re-detection never reopens |

- Reject transitions not in the table with `409 INVALID_TRANSITION` (`400` reserved for malformed/unknown state).
- `verified_fixed` requires an existing verification record with `outcome = "passed"` for the same finding and user whose `scan_id` is newer than `last_detected`; direct `open → verified_fixed` is never allowed from a client request.
- User actions write a row to `finding_events (user_id, finding_id, from_state, to_state, note, created_at, actor)` so history is auditable; the `note` is stored, not dropped.
- All state changes run inside the owner-scoped transaction (Section 3) so concurrent updates are serialized per finding (row lock or optimistic `where lifecycle_state = $from`).

**Verification records.**

- `finding_verifications` gains `user_id uuid not null`, composite FK `(finding_id, user_id) → findings(id, user_id)`.
- `recordVerification(userId, { findingId, scanId, outcome, evidence })` must verify the finding belongs to `userId` and the scan belongs to `userId`.
- Auto-resolution during a scan: for every finding of that user on that host whose rule now `pass`es, insert a verification with `outcome = "passed"` and `scan_id`, and move `fixed_pending_verification` → `verified_fixed`; for rules still failing, `outcome = "failed"` and `verified_fixed` → `reopened` (existing rule retained, now with evidence).
- Verification evidence is redacted to evidence keys, not raw secrets.

**Dismissal.**

- Dismissing requires a note (reason) and is recorded in `finding_events`.
- Dismissal survives re-detection (current behavior kept) but does not hide the finding from counts; it stays readable.

### 7.4 Affected and new files

- Modify: `api/findings.js` (transition validation, 409), `api/_lib/findings.js` (state machine, owner-scoped `recordVerification`, event writes, notes), `api/_lib/schema.js`/`db/schema.sql` (columns, `finding_events`), `api/scan.js` (resolution hook after saveFindings).
- New: `api/_lib/findingState.js` (pure transition table), `tests/finding-lifecycle.test.js`, `tests/finding-verification.test.js`.

### 7.5 API and database changes

- `POST /api/findings/<id>/lifecycle` returns `409` with `code: "INVALID_TRANSITION"` and `from`/`to` for disallowed paths; `200` unchanged otherwise.
- New table `finding_events` with `user_id`, `finding_id` composite FK, plus `(finding_id, created_at)` index.

### 7.6 Security implications

- A user cannot mark another user's finding fixed or dismiss it.
- `verified_fixed` is only reachable with evidence.
- Notes (which may contain sensitive context) are scoped to the owner.

### 7.7 Compatibility implications

Existing findings in archive are not transitioned. The UI must handle 409 responses; the current UI likely only expects 200/400/404 (check `src/` before deploy).

### 7.8 Required tests

Every allowed transition; every disallowed transition returns 409; `open → verified_fixed` rejected; `verified_fixed` without verification record rejected; reopening on re-detection; dismissal not reopened; cross-user update → 404; note stored; concurrent lifecycle updates (one wins, other 409/404); resolution creates verification for the owning user only.

### 7.9 Acceptance criteria

- The transition table is enforced server-side; no out-of-table state change can be persisted.
- Every `verified_fixed` finding has at least one passed verification record with a newer scan for the same owner.
- All lifecycle writes emit a `finding_events` row with the actor.

### 7.10 Migration and rollback

Forward: add nullable `user_id` then backfill via archive cutover (no legacy findings remain), set `not null`, add `finding_events`. Rollback keeps the state machine in code; reverting to the old permissive endpoint re-opens the gap, so rollback of the state machine is not permitted without the tenant-scoping fence remaining in place.

---

## 8. CWE mapping

### 8.1 Root cause

`CWE_BY_RULE` in `api/_lib/findings.js:57-71` contains three literal `"CWE-..."` placeholders (`http-methods`, `redirect-chain`, `subdomains`), and maps `dmarc`, `spf`, `dkim`, and `mx` all to `CWE-352` (Cross-Site Request Forgery), which is unrelated to email authentication or mail routing. Findings therefore carry null/placeholder or misleading CWE identifiers.

### 8.2 Confirmed current-code facts

- `api/_lib/findings.js:68-70`: `"http-methods": "CWE-..."`, `"redirect-chain": "CWE-..."`, `"subdomains": "CWE-..."`.
- `api/_lib/findings.js:57-67`: `dmarc`, `spf`, `dkim`, `mx` → `CWE-352`.
- `findingFromCheck` copies `cwe: CWE_BY_RULE[check.rule] || null` (`134`).

### 8.3 Proposed correction

Use one CWE per rule, chosen from the rule's actual check semantics (each rule's check in `scanCore.js` must be read before finalising; the table below is the proposed default):

| Rule | Proposed CWE | Rationale |
|---|---|---|
| `http-methods` | CWE-650 (Trusting HTTP Permission Methods on the Server Side) | Risky methods (PUT/DELETE/TRACE) enabled/exposed |
| `redirect-chain` | CWE-601 (URL Redirection to Untrusted Site) if the check is an open redirect; CWE-319 (Cleartext Transmission) if the finding is an insecure HTTP hop | Depends on what the rule actually reports; pick one after reading its checks |
| `subdomains` | CWE-668 (Exposure of Resource to Wrong Sphere) | Sensitive subdomain reachable without protection |
| `dmarc` | CWE-290 (Authentication Bypass by Spoofing) | Missing policy allows spoofed mail |
| `spf` | CWE-290 | Sender policy gap enables spoofing |
| `dkim` | CWE-345 (Insufficient Verification of Data Authenticity) | Signing/verification gap |
| `mx` | CWE-290 (dead/claimable mail hosts enable spoofing or mail loss) | Reclassify from CWE-352 |
| all others | keep current values | No change found in this review |

- Remove placeholders entirely: `CWE_BY_RULE` must contain only real `CWE-<digits>` values or the rule must be absent (null) with a test asserting no placeholder values exist.
- Keep the mapping in one exported constant used by both the finding model and the UI detail view.

### 8.4 Affected and new files

- Modify: `api/_lib/findings.js` (`CWE_BY_RULE`, export it for tests), any `src/` display that hardcodes CWE labels.
- New: `tests/cwe-map.test.js`.

### 8.5 API and database changes

New findings store the corrected CWE. Existing rows (archived in Section 3) keep their old value; no in-place update of live rows is required. If a backfill is desired, it is a single `update findings set cwe = … where rule = …` in a migration, allowed only before the archive cutover and never across tenants.

### 8.6 Security implications

No direct security effect; improves report accuracy and triage (CSRF label on DMARC misleads users).

### 8.7 Compatibility implications

Frontend that displays `finding.cwe` needs no change except it will now show real values.

### 8.8 Required tests

Every rule in `RULE_TITLES` either maps to a real `^CWE-\d+$` value or null intentionally; no value is `CWE-...`; `CWE-352` is not used for mail rules; `CWE_BY_RULE` is deterministic.

### 8.9 Acceptance criteria

- No `CWE-...` placeholder remains in the codebase.
- Each of `dmarc`, `spf`, `dkim`, `mx` maps to a spoofing/authenticity CWE, not CWE-352.
- A test asserts all mapped values match `^CWE-\d+$`.

### 8.10 Migration and rollback

Additive mapping change only; rollback restores the constant. No schema change.

---

## 9. API and documentation consistency

### 9.1 Root cause

Documentation, endpoint count and route comments drifted from the code. `AGENTS.md` still states "5 serverless endpoints only" while the repo has 12 top-level `api/*.js` files, exactly at the Hobby 12-function limit; adding another top-level file would break the deployment limit. The findings endpoint header documents its routes, but the actual path parsing accepts anything after `/api/findings/<id>/…` and only matches `lifecycle`; errors are inconsistent (`{ error }` vs `{ error, code }`). Nothing enforces the endpoint budget or the documented routes.

### 9.2 Confirmed current-code facts

- `api/*.js` (12): `admin, auth, checkout, findings, health, jobs, ownership, quota, razorpay-webhook, scan, verify, vitals`.
- `api/findings.js:8-10` documents `GET /api/findings?asset=&state=`, `GET /api/findings?id=<id>`, `POST /api/findings/<id>/lifecycle {state}`.
- `api/findings.js:75-76` parses `rest[0]` as id and `rest[1] === "lifecycle"`; the response body uses `{ error, code }` for 401/404/findings errors, while other endpoints may differ.
- `api/scan.js` returns `{ error, code, host, txtName, needsOwnership, ... }` for gated responses.
- AGENTS.md: "5 serverless endpoints only: api/scan|verify|auth|admin|health" — stale (see repo's AGENTS.md "Key architecture pointers").

### 9.3 Proposed correction

1. **No new top-level endpoint files.** New capabilities live in existing files: ownership grant actions in `api/ownership.js`, finding events in `api/findings.js`, quota info in `api/quota.js`. Add a test `tests/api-surface.test.js` asserting `api/*.js` has at most 12 files and every route prefix in the docs exists.
2. **Route table as data.** Define route matching per endpoint (e.g., `api/findings.js` accepts exactly `GET /api/findings`, `GET /api/findings?id=`, `POST /api/findings/<uuid>/lifecycle`). Reject unknown subpaths with 404 and no internal detail.
3. **Unified error envelope.** Every JSON error uses `{ error: string, code: string }` with a small shared constant set (`UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `INVALID_STATE`, `INVALID_TRANSITION`, `OWNERSHIP_GRANT_REQUIRED`, `RATE_LIMITED`, `MALFORMED`). Success responses keep their current shape.
4. **Docs sync.** Update `AGENTS.md` "5 serverless endpoints" → the actual 12 (and note the Hobby 12-function limit is fully consumed); update `docs/` API pages and `README` to the new ownership actions, lifecycle transitions, error codes; update `AUDIT.md`/handoff notes only if they list endpoints. Do not touch untracked handoff files (AGENTS.md "Never commit").
5. **Testing the docs.** A doc-assertion test greps the listed endpoint names in `AGENTS.md` and `docs/` and checks they match `api/*.js`.

### 9.4 Affected and new files

- Modify: `api/findings.js` (route table, error codes), `api/ownership.js` (actions), `api/scan.js` (error codes), `AGENTS.md` (endpoint list), `docs/` pages that describe endpoints, `README.md` if it lists routes.
- New: `api/_lib/errors.js` (code constants + helper), `tests/api-surface.test.js`, `tests/api-errors.test.js`.

### 9.5 API and database changes

No database change. Additive error codes; the old `error` string remains.

### 9.6 Security implications

- Explicit route rejection prevents path-confusion bugs (e.g., `/api/findings/<id>/lifecycle/../../` style inputs) and unintended method handling.
- Consistent 404 for cross-tenant ids (Section 3) depends on this envelope.

### 9.7 Compatibility implications

Clients keying on the `error` string are unaffected; code that relied on undocumented subpaths now gets 404.

### 9.8 Required tests

Snapshot of allowed routes per endpoint; unknown subpath → 404 with `{error, code}`; error envelope test for each endpoint's 401/400/404; endpoint count ≤ 12; AGENTS.md endpoint list matches `api/*.js`; new ownership actions reachable.

### 9.9 Acceptance criteria

- `api/*.js` count is 12 and any new route lives inside an existing file.
- Every error response from touched endpoints has `error` and `code` strings from the shared set.
- `AGENTS.md` and `docs/` list exactly the current endpoints and actions.

### 9.10 Migration and rollback

Docs and code change together; no data migration. Rollback restores old docs; the route table is additive-safe.

---

## 10. Codebase scanner heuristic accuracy and Node/Python parity

### 10.1 Root cause

The Node (`packages/kernscan/src/codeScan.js`, 959 lines) and Python (`packages/kernscan-python/kernscan/code_scan.py`, 894 lines) scanners are separate implementations of the same rule set, with no shared rule catalogue, no golden corpus, and no cross-language parity test. Regex differences (JS vs Python syntax, word boundaries, case flags), path handling, ignore logic, and edge-case messages drift; heuristic rules (entropy sweep, generic credentials, plain-HTTP) have known false positives and false negatives that are not pinned by fixtures.

### 10.2 Confirmed current-code facts

- Both files exist and implement overlapping rule families: secret patterns (`private-key`, `aws-access-key`, `github-token`, `github-pat`, `google-api-key`, `stripe-live`, `slack-token`, `openai-key`, `anthropic-key`), file rules (`secrets-in-files`, `generic-credentials`, `env-files`, `gitignore-gaps`, `config-files`), code rules (`eval`, `new-function`, `tls-bypass`, `sql-concat`, `shell-exec`, `weak-hash`, `insecure-random`, `cors-open`, `react-html`, `open-redirect`, `deserialize`, `jwt-misuse`, `weak-cipher`, `static-iv`, `path-traversal`, `log-secret`, `plain-http`), and repository checks (`dependencies`, `tracked-secrets`, `git-history`, `entropy-sweep`, `infra`, `versions-locked`).
- There is no shared fixture directory for scanner expectations (`tests/fixtures/scoring/` is proposed in Section 1, not present).
- `src/lib/githubScan.js` is a separate client-side runner (603 lines) that calls the same rule concept for GitHub repos; parity with the package scanners is not tested.

### 10.3 Proposed correction

**Shared catalogue and fixtures.**

1. Extract a single JSON rule catalogue `packages/kernscan/rules.json` (id, severity, language regex or pattern, message, fix, applies-to) consumed by Node directly and by Python via `json`. Regexes are written as ECMA-262 compatible strings; Python compiles the same strings with `re` equivalents verified per rule (a small translation table is allowed only where syntax differs, with a fixture proving same matches).
2. Golden corpus under `tests/fixtures/scanner/`: positive and negative files per rule (e.g., `github-token.positive.txt`, `github-token.negative.txt`), with an expected-findings JSON (rule, file, line). Both implementations must produce identical normalized findings (rule, severity, file, line, message, masked evidence) for every fixture.
3. Add a parity test that runs Node and Python scanners on the corpus and compares normalized JSON byte-for-byte.

**Heuristic accuracy fixes (per rule, with fixtures first).**

- Secret patterns: require token boundaries without relying on `\b` for `_`-adjacent tokens; mask evidence consistently (`_mask`); exclude fixture/test paths only via explicit ignore (`.kernscanignore`), never by hardcoded directory names.
- `entropy-sweep`: require a credential-adjacent keyword within the same assignment/line (current Python behavior names "High-entropy string" at low severity); exclude UUIDs, base64 hashes, minified bundles, and lockfiles with fixtures; cap findings per file.
- `generic-credentials`: exclude obvious placeholders (`example`, `changeme`, `your_`, `${…}`, `<…>`) and environment-variable references; test positives and negatives.
- `plain-http`: keep the localhost/W3C/schema allowlist; require word boundary before `http://` so `https://` never matches; test.
- `dependencies`: normalize unsupported-lockfile messaging between Node and Python; exit gracefully when npm is unavailable (already returns a low finding).
- `git-history`: identical commit ordering, identical masking, identical rule ids; fixture a small git repo or a canned history slice.
- Ignore semantics: same default ignores (`node_modules`, `.git`, lockfiles where applicable), same `.kernscanignore` parsing (negation, `/` anchoring) with shared fixtures.
- Scoring (Section 1) is shared too: both scanners compute score/coverage from the same catalogue, no per-language scoring code.

### 10.4 Affected and new files

- Modify: `packages/kernscan/src/codeScan.js`, `packages/kernscan-python/kernscan/code_scan.py` (consume catalogue, normalize output), `scripts/sync-scanner-pkg.mjs` (sync catalogue/fixtures if mirrored), `src/lib/githubScan.js` (align rule ids/messages), docs for scanner checks (`docs/checks.md` if it documents rules).
- New: `packages/kernscan/rules.json`, `tests/fixtures/scanner/**`, `tests/scanner-parity.test.js`, Python test or `tests/scanner-fixtures.test.js`.

### 10.5 API and database changes

None. Finding rule ids stay the same so existing CWE/lifecycle maps (Sections 7–8) apply.

### 10.6 Security implications

- Fewer false negatives in secret detection (boundary and entropy fixes with fixtures).
- No secret values printed in evidence (consistent masking).

### 10.7 Compatibility implications

Stricter heuristics may reduce noisy findings; rule ids unchanged so stored findings still resolve. Node/Python output normalized so CLI JSON consumers see identical fields.

### 10.8 Required tests

Per-rule positive/negative fixtures in both languages; parity comparison on the whole corpus; ignore-file semantics tests; mask tests (no full secret in output); deterministic ordering (path, line, rule); empty repo; unreadable file; binary file skipped; large file cap.

### 10.9 Acceptance criteria

- Node and Python produce identical normalized findings for every fixture.
- Every rule has at least one positive and one negative fixture.
- No raw secret appears in any scanner output for any fixture.
- `src/lib/githubScan.js` uses the same rule ids as the catalogue.

### 10.10 Migration and rollback

Code and fixtures only. Rollback restores prior implementations; the catalogue JSON is additive and can stay.

---

## 11. Cross-feature integration risks

1. **RLS vs. scan findings write path.** `saveFindings` is called from `api/scan.js` after a scan; the scan may be for a host the user holds a grant for, but the transaction must set `app.user_id` before any findings insert. Any background job (Section 3 scheduled purge, DNS recheck) must connect as a privileged role, not the runtime role, or run per-user scoped transactions.
2. **Ownership grant vs. scan flow.** Moving from per-request TXT verification to grants changes the `api/scan.js` gating logic and the `needsOwnership` exchange. The frontend ownership UI (`src/` ownership flow) must be updated in the same release; otherwise users are stuck at the old token step.
3. **Preview cache vs. authorization.** Cache keys and the `previewCacheKey` guard (`api/scan.js:280`) must be redesigned so authorized full scans never read preview cache; a bug here reintroduces preview reuse risk.
4. **Quota transition double-count.** Reading `max(user bucket, email bucket)` while writing only the user bucket can block a legitimate user for up to 7 days if their old email bucket was near the limit under the old key; acceptable and documented.
5. **Schema consolidation vs. live database.** `ensureStoreSchema` currently repairs old databases; removing it before the versioned baseline migration runs in production would break environments that rely on lazy DDL. Deploy order: run `db:migrate` (baseline) first, then deploy runtime without DDL.
6. **Scoring catalogue vs. stored findings.** Changing check results (adding `status: "error"`/`not_evaluated`) changes which checks become findings (only fail/warn are stored). Confirm the UI and findings model treat `warn` the same as today.
7. **TLS change vs. existing scan checks.** Certificate checks that currently rely on `rejectUnauthorized: false` handshake success will now fail for expired/invalid certs before the manual inspection; the check must catch the verification error and still report certificate details via `socket.getPeerCertificate()` on the failed handshake where Node exposes it, otherwise report chain failure with the error.
8. **CWE change vs. stored findings/UI.** Existing (archived) rows keep old CWEs; new rows use corrected ones. Any UI grouping by CWE must tolerate both.
9. **Endpoint limit vs. new features.** All redesigns must fit in the existing 12 endpoint files; adding `api/grants.js` or `api/events.js` would exceed Hobby's 12-function limit. Route additions go inside `api/ownership.js` and `api/findings.js`.
10. **Node/Python parity vs. finding rule ids.** Changing scanner rule ids would orphan CWE/severity maps and stored findings; keep ids stable.
11. **Ownership grants vs. subdomain discovery.** Deep discovery probes `COMMON_SUBDOMAINS` (`scanCore.js:1407-1421`) without grants; findings for discovered subdomains must not be persisted unless the user has a grant for each subdomain, otherwise a user with a grant for `example.com` could create findings for `admin.example.com` without proving control of it.
12. **Rollback of the application vs. new NOT NULL constraints.** Reverting to old code that inserts findings without `user_id` will fail closed (constraint error). This is intended, but the rollback runbook must state that findings writes will error on the old build until the new build is restored.

---

## 12. Dependency and implementation order

Ordered so each step is independently deployable and testable, and no step leaves a security regression:

1. **Baseline + schema (Section 6).** Versioned migration ledger, move `findings`/`finding_verifications` into migrations, baseline matching current DB. *(No behavior change.)*
2. **Scoring catalogue (Section 1).** Shared catalogue + fixtures + deterministic tests. *(Response additive; no auth dependency.)*
3. **TLS/DNS hardening (Section 2).** Safe-fetch helper, real verification, pinned DNS, tests. *(Independent of auth.)*
4. **CWE mapping (Section 8).** Constant + test. *(Independent, quick win.)*
5. **API surface + errors (Section 9).** Route table, error envelope, endpoint-count test, docs sync. *(Independent; do before findings changes so new codes are reused.)*
6. **Findings ownership, RLS, archive (Section 3).** Archive legacy rows → `user_id` columns/constraints → RLS + non-owner role → `withUser` helper → scope all findings functions and API. *(Depends on 1 for migrations; enables 7 and 4.)*
7. **Finding lifecycle and verification (Section 7).** State machine, events, owner-scoped verification. *(Depends on 6.)*
8. **Ownership tokens and grants (Section 5).** Tables, issue/verify/revoke, exact TXT match, TTL, grants. *(Depends on 1; independent of 6 except `user_id` in grants.)*
9. **Full-scan authorization + quota migration (Section 4).** Depth matrix, verified-email-no-account flow, grant-based scan gate, quota key transition, preview reuse guard. *(Depends on 5, 6, 8.)*
10. **Scanner parity (Section 10).** Shared catalogue + fixtures + heuristic fixes. *(Depends on 2: P-2 must complete first; do not run P-10 in parallel with P-2. P-10 may then run in parallel with 7–9.)*
11. **Cutover checks.** Run full gates (tests, lint, build, preview QA), run RLS verification script in staging with the app role, then production with baseline migration before runtime deploy.

Sections 2, 4, 5 cannot ship without their tests being green because they change who can scan what. Sections 1, 3, 6–10 can ship in separate PRs if each PR keeps the gates green.

---

## 13. Prioritized remediation roadmap

### P0 — must fix before merge/deploy

- Findings tenant isolation: owner column, owner-scoped queries, per-user dedupe, cross-tenant 404 (Section 3.3).
- RLS + non-owner role + transaction-local user context, forward-only rollback fence, legacy archive (Sections 3.3, 3.5).
- Ownership token hardening: format, hashing, 15-minute TTL, single use, exact TXT match, owner/host binding (Section 5.3).
- Ownership grants: per-user/host, 24-hour expiry, revocation, renewal (Section 5.3).
- Full-scan authorization: ownership required for premium/deep/full; preview cache cannot be promoted; no-account report path has no findings persistence (Section 4.3–4.6).
- SSRF/TLS: `rejectUnauthorized: true`, pinned validated address, fail-closed non-public rejection (Section 2.3).
- CWE placeholders and mail CWE-352 misuse corrected (Section 8.3).
- Versioned schema migration baseline; remove runtime DDL; ledger + checksum (Section 6.3).
- Endpoint budget test and docs endpoint list fixed (Section 9.3).

### P1 — must fix in the same release train

- Lifecycle state machine, 409 transitions, verification-record requirement for `verified_fixed`, `finding_events` audit rows (Section 7.3–7.5).
- Quota identity transition (email→user_id, max of buckets for 7 days) (Section 4.5).
- Scoring catalogue: error/not_evaluated in coverage, grade withheld below 100%, `scoring_version` stored (Section 1.3).
- Unified error envelope and route tables for scan/ownership/findings (Section 9.3).
- Node/Python shared rule catalogue, golden fixtures, parity test (Section 10.3).

### P2 — hardening and follow-up

- Scanner heuristic accuracy refinements (entropy/generic credentials/plain-HTTP false positives) with fixtures (Section 10.3).
- DNS recheck job and `dns_stale` flag (Section 5.3, optional).
- `src/lib/githubScan.js` alignment to shared rule catalogue (Section 10.9).
- Docs changelog and README updates (Section 9.3).
- Subdomain parent-inheritance considered as future opt-in, not built (Section 5.3).
- Archive retention job after 90 days (Section 3.3, D4).

---

## 14. Final acceptance checklist

Each unchecked item is a requirement for implementation, not a statement that it currently holds.

- [ ] `npm.cmd test -- --run`, `node node_modules/eslint/bin/eslint.js .`, `npm.cmd run build` pass on the final code (run at implementation time, not now).
- [ ] `api/*.js` has at most 12 files; every new route is inside an existing file; docs list exactly the current endpoints and actions.
- [ ] `findings`, `finding_verifications`, `finding_events`, `scans` have `user_id`; live tables have zero null owners; app role lacks table ownership and `bypassrls`; RLS forced on tenant tables.
- [ ] Every findings/verification/event query includes `user_id` and runs in a transaction with `set_config('app.user_id', $1, true)`; pooled-connection reuse test proves no context leak.
- [ ] Two users scanning the same host get independent findings; cross-user read/update/verify returns 404.
- [ ] Legacy findings moved to archive tables; archive unreadable by the app role; rollback simulation returns zero rows for unscoped old queries.
- [ ] Down migrations never drop `user_id`, composite keys, RLS policies, or the non-owner role.
- [ ] Ownership token is `ksv_` + 32 hex, SHA-256 at rest, 15-minute TTL, single-use, bound to user/principal + normalized host, exact TXT match, attempt-limited.
- [ ] Grants: 24-hour TTL, exact-host scope, renewal via fresh challenge, immediate revocation, DNS loss stops renewal; multiple accounts can verify the same host independently.
- [ ] Premium/deep/full require an active grant for the exact host; anonymous and signed-in-no-grant callers get no active probes; preview cache never produces findings or saved scans.
- [ ] Verified-email no-account workflow still delivers a report and writes zero findings/scans.
- [ ] Quota transition: old and new buckets both checked, only new key incremented, old keys ignored after 7 days.
- [ ] `rejectUnauthorized: true`; no production path sets verification off; every outbound probe uses the pinned validated address; non-public addresses rejected fail-closed, including redirects and subdomain probes.
- [ ] Scoring: required check errors/omissions lower coverage, block complete grade, unknown rules ignored, Node/Python identical on golden fixtures, `scoring_version` stored.
- [ ] CWE: no `CWE-...` placeholder; mail rules no longer CWE-352; all values match `^CWE-\d+$`.
- [ ] Lifecycle: transition table enforced; `verified_fixed` requires a passed verification record; notes stored; events recorded; cross-user transitions 404.
- [ ] Schema: fresh DB migrated only by `npm run db:migrate` has all tables; migrate twice is a no-op; edited applied migration fails checksum; runtime issues no DDL.
- [ ] Scanner: Node and Python identical normalized findings on every fixture; every rule has positive and negative fixture; no raw secret in output.
- [ ] No untracked handoff files were modified; `AGENTS.md` endpoint list updated; no new top-level endpoint file.

---

## Consolidated architecture (summary)

```
Browser / CLI
   │  session cookie (kv_session) · anonymous principal (email-verified, short-lived)
   ▼
api/*.js (12 functions, no new files)
   ├─ /api/auth, /api/verify        → identity (session, email proof)
   ├─ /api/ownership                → issue challenge (ksv_…, 15 min) · verify TXT (exact) → grant (24 h) · revoke
   ├─ /api/scan                     → authorization matrix → pinned-address probes → scoring catalogue → findings
   ├─ /api/findings                 → owner-scoped list/get/lifecycle (state machine, 409)
   ├─ /api/quota, /api/checkout, /api/razorpay-webhook, /api/admin, /api/jobs, /api/health, /api/vitals
   ▼
api/_lib
   ├─ tenantDb.withUser(userId) ──► Postgres as kernscan_app (non-owner, RLS forced, app.user_id per tx)
   ├─ findings.js  (all fns take userId)   ├─ ownership.js (hash, TTL, exact match, grants)
   ├─ scanCore.js + safeFetch.js (DNS pin, TLS verify)   ├─ scoringCatalogue.js (versioned)
   ├─ authorization.js (pure depth × identity policy)   ├─ findingState.js (transition table)
   └─ schema.js → read-only manifest; db/migrations/*.sql owned by migration role only
packages/kernscan (Node) + packages/kernscan-python + shared rules.json + tests/fixtures/scanner
```

---

## Complete affected-file inventory

**Modify (existing):**

- `api/scan.js` — authorization matrix, grant-based gate, preview cache guard, quota keys, findings persistence with `userId`, error codes.
- `api/findings.js` — route table, owner-scoped calls, 409 transitions, error envelope.
- `api/ownership.js` — session/principal requirement, actions `issue`/`verify`/`revoke`, rate limits, grant responses.
- `api/_lib/findings.js` — owner-scoped queries, per-user dedupe upsert, state machine, events, verification, CWE map.
- `api/_lib/ownership.js` — token format/hash/TTL/single-use, exact TXT match, grant functions.
- `api/_lib/scanCore.js` — scoring/coverage from catalogue, pinned DNS, safe fetch, TLS evidence.
- `api/_lib/tls.js` — `rejectUnauthorized: true`, chain/hostname evidence.
- `api/_lib/deepQuota.js` — user-keyed quota + transition read.
- `api/_lib/store.js` — `saveScan` user_id + scoring_version; key conventions.
- `api/_lib/schema.js` — remove runtime DDL, become manifest/readiness check.
- `api/_lib/db.js` — app-role connection, `withUser` transaction helper.
- `api/_lib/verifyToken.js` — only if email-proof principal is added there (review during implementation).
- `db/schema.sql` — baseline/ledger alignment.
- `scripts/db-migrate.mjs` — versioned runner, transaction, checksum, dry-run.
- `scripts/rollback.sh` — ensure it never drops ownership/RLS objects.
- `scripts/sync-scanner-pkg.mjs` — sync catalogue/fixtures if mirrored.
- `packages/kernscan/src/codeScan.js`, `packages/kernscan-python/kernscan/code_scan.py` — shared catalogue, parity, heuristics.
- `src/lib/githubScan.js` — align rule ids/messages.
- `AGENTS.md`, `docs/` API/check pages, `README.md` — endpoint list, actions, error codes, migration command.
- Frontend files under `src/` that call ownership/scan/findings (find during implementation; at minimum the ownership flow and the lifecycle UI for 409 handling).

**New:**

- `api/_lib/scoringCatalogue.js`
- `api/_lib/safeFetch.js`
- `api/_lib/authorization.js`
- `api/_lib/tenantDb.js`
- `api/_lib/findingState.js`
- `api/_lib/errors.js`
- `api/_lib/schemaManifest.js`
- `db/migrations/0001_init.sql`, `0002_findings.sql`, `0003_ownership.sql`, `0004_findings_ownership_expand.sql`, `0005_app_role_provision.sql`, `0006_findings_ownership_enforce.sql`, `0007_rls_enforce.sql`
- `packages/kernscan/rules.json`
- `scripts/verify-rls.mjs`
- `tests/fixtures/scoring/**`, `tests/fixtures/scanner/**`
- `tests/scoring.test.js`, `tests/tls.test.js`, `tests/ssrf.test.js`, `tests/findings-isolation.test.js`, `tests/tenant-db.test.js`, `tests/ownership.test.js`, `tests/ownership-grants.test.js`, `tests/authorization.test.js`, `tests/quota-migration.test.js`, `tests/finding-lifecycle.test.js`, `tests/finding-verification.test.js`, `tests/cwe-map.test.js`, `tests/api-surface.test.js`, `tests/api-errors.test.js`, `tests/schema.test.js`, `tests/migrations.test.js`, `tests/scanner-parity.test.js`

**Archive tables (created by migration):** `findings_legacy_archive`, `finding_verifications_legacy_archive`, `scans_legacy_archive`.

---

## Database migration plan

> **Superseded in full — see §A.7 items 8, 20–22, 24, 26 and §C.1/§C.2.** This numbered plan is historical; the definitive seven-file sequence and privileged-session cutover gate are in Appendix C.

1. `0001_init.sql` — idempotent baseline of current `db/schema.sql` plus `schema_migrations` ledger.
2. `0002_findings.sql` — `findings`, `finding_verifications` moved from `api/_lib/schema.js` into versioned SQL, including existing columns and indexes.
3. `0003_ownership.sql` — `ownership_challenges`, `domain_grants`, indexes.
4. `0004_findings_ownership.sql` — archive tables; move rows with `user_id is null`; add `user_id` columns; backfill nothing; set `not null`; composite unique `(user_id, asset, rule, fingerprint)`; composite FKs; `finding_events`; `scans.user_id`; `scans.scoring_version`.
5. `0005_rls.sql` — create `kernscan_app` role (if absent) with login inherited from env-managed password; grant `usage on schema public`, `select/insert/update/delete` on tenant tables, `select` on reference tables; enable + force RLS; create policies using `current_setting('app.user_id', true)`.
6. Deploy runtime with `DATABASE_URL_APP`; verify `/api/health` reports `rls: "enabled"`; run `scripts/verify-rls.mjs` against production (read-only checks).

Each file is applied once, in a transaction, with checksum recorded. Existing production DBs: `0001` and `0002` are idempotent (`create … if not exists`, `add column if not exists`) so they no-op where the lazy DDL already created objects.

## Safe application and database rollback strategy

> **Superseded in part — see §A.7 items 8, 24, 26 and §C.5.** Rollback is limited to tenant-aware builds using `DATABASE_URL_APP`/`kernscan_app`; a pre-cutover owner-credential build must never be restored. The historical "redeploy previous build" wording is superseded: an owner-connected build is not rollback-eligible because RLS does not constrain privileged/owner connections.

- **Never drop** `user_id`, composite keys, RLS policies, `kernscan_app`, or archive tables in a rollback.
- **Application rollback:** redeploy only a previous tenant-aware build that uses `DATABASE_URL_APP` and `kernscan_app`; if no such build is safe, keep tenant endpoints fail-closed `503`. Under the tenant-aware build, RLS applies to `kernscan_app`; the retired owner-connected build must never be restored because owner/privileged queries can bypass RLS. Old tenant-aware code writing findings without `user_id` fails closed on the `not null` constraint.
- **Runtime role prerequisite:** `DATABASE_URL_APP` must be verified as `kernscan_app` before the new build goes live. If the runtime lacks the role or sees RLS disabled, it must refuse tenant-scoped requests (`503 TENANT_UNAVAILABLE`) rather than fall back to an owner connection.
- **Pre-migration backup:** run `scripts/backup-db.sh` before `0004` and again before `0006`; restore only for catastrophic failure, into a controlled database, then re-run the forward migrations and the full Appendix C.2 gate before serving traffic. Never run a down migration that drops ownership, never restore the old owner-connected runtime.
- **Archive purge:** only after the 90-day retention window, via an explicit job using the owner role (D4). Not part of rollback.

## Security acceptance checklist

- [ ] Cross-tenant findings read/update/verify returns 404; list excludes other users.
- [ ] RLS forced on all tenant tables; app role is non-owner and cannot bypass RLS; no `app.user_id` → zero rows; pooled transaction-local context cannot leak.
- [ ] Legacy rows archived; app role cannot read archive; unscoped rollback queries see zero rows.
- [ ] Ownership token: 128-bit, hashed at rest, 15 min, single-use, exact TXT match, bound to user+host, attempt-limited, rate-limited.
- [ ] Grant: per user+exact host, 24 h TTL, renewal by fresh challenge, immediate revoke, DNS loss stops renewal.
- [ ] Premium/deep/full scans deny anonymous and no-grant callers; preview cache cannot be promoted to findings/saved scans.
- [ ] Verified-email no-account report path persists zero findings/scans.
- [ ] Quota transition blocks on either bucket; new requests increment only user key.
- [ ] `rejectUnauthorized: true`; pinned DNS; any non-public address blocks; redirects and subdomain probes validated.
- [ ] No `CWE-...` placeholder; no CWE-352 on mail rules.
- [ ] Lifecycle transitions restricted; `verified_fixed` requires a passed verification; cross-user transitions 404.
- [ ] Endpoint count ≤ 12; docs match routes; error envelope consistent.

---

## Five unresolved decisions requiring approval

**D1 — RLS enforcement role.**

- Option A (recommended): dedicated non-owner database role `kernscan_app` via `DATABASE_URL_APP`, RLS forced, transaction-local `app.user_id`; application refuses tenant queries without it.
- Option B: application-layer `user_id` predicates only; RLS documented but not enabled.
- Risks: A requires a second connection string/role in Vercel env and a cutover check; B leaves the rollback fence open (old unscoped code would leak after revert), which contradicts the Section 3 correction.
- **Default: A.**

**D2 — Anonymous verified-email report scope.**

- Option A (recommended): no-account visitors may verify an email + host TXT challenge and receive a full report by email/inline, but no `findings`/`scans` rows are persisted for them; a later signup must rescan.
- Option B: persist anonymous reports under a provisional principal and allow claiming on signup.
- Risks: B creates unowned tenant rows and a claim flow that conflicts with RLS; A keeps isolation clean.
- **Default: A.**

**D3 — Ownership grant lifetime and DNS recheck.**

- Option A (recommended): 24-hour grant TTL from verification; renewal only with a fresh challenge + TXT check; optional hourly lazy DNS recheck sets `dns_stale` and blocks renewal, but does not shorten the TTL on its own.
- Option B: 24-hour TTL with 7-day recheck (previous proposal); a lapsed DNS record would still authorize renewals up to 7 days.
- Option C: shorter 1-hour TTL — more friction, frequent re-verification.
- Risks: A requires users to re-verify daily; B widens the window after DNS removal.
- **Default: A** (challenge TTL 15 minutes, grant TTL 24 hours, revocation immediate, DNS disappearance stops renewal).

**D4 — Legacy findings migration and retention.**

- Option A (recommended): move all pre-ownership `findings`/`finding_verifications`/`scans` rows into archive tables unreadable by the app role, retain 90 days, then purge via an owner-role job.
- Option B: delete legacy rows at cutover (simpler, irreversible).
- Option C: backfill legacy rows to a synthetic admin user (visible in one account; conflicts with the "no shared owner" principle).
- Risks: A needs storage and a scheduled purge; B loses audit history; C creates a cross-tenant-style owner.
- **Default: A**, 90-day retention.

**D5 — Quota identity migration (email → user_id).**

- Option A (recommended): for 7 days after cutover, read both `deep:email:<email>` (from the session's verified email) and `deep:user:<user_id>`, gate on the maximum, and write only the user key; after 7 days ignore old keys; keep `deep:ip:<ip>` as a network safety cap.
- Option B: hard cutover — old email buckets ignored immediately (users may get 2× quota in the transition week).
- Option C: copy email counts into user buckets at first sign-in (needs email→user mapping and can double-count).
- Risks: A blocks a rare user for the rest of the week if their old bucket was already at the limit; B is simpler but allows temporary overuse.
- **Default: A.**

---

## Final implementation-readiness verdict

> **Superseded — see §A.7 items 26–27 and §C.7.** D1–D5 are approved in §A.1; this earlier readiness paragraph predates Appendix C and is historical.

**Not implementation-ready until D1–D5 are approved.** The design is complete and internally consistent for Sections 1–14; the forward-only rollback fence in Section 3 depends on D1 (RLS + non-owner role), the no-account report scope depends on D2, and the grant/quota/archive parameters depend on D3–D5. Once those five decisions are confirmed, implementation should start with Section 6 (migration baseline) and Section 3 (ownership/RLS), with Section 1, 2, 8, and 9 as parallel-safe independent PRs.


---

# Appendix — Approved revision: D1–D5, resolved ambiguities, migration sequence, and implementation plan

**Recorded:** 2026-12-30, appended to the design document above. Design-only revision.

**Evidence boundary for this appendix:** no application source file was modified; no test, build, lint, migration, scan, or deployment was run for this revision. Every "proposed" value below is design, not current behaviour. Where a current-code fact is stated it carries a `path:line` citation read from branch `phase-1-evidence-engine` at `b00b5bc`. The document above (Sections 1–14 and the consolidated deliverables) is preserved unchanged; this appendix records the approvals, resolves the remaining ambiguities, replaces the superseded statements listed in §A.7, and fixes the final sequence.

## A.1 Approvals recorded — D1–D5 (approved 2026-12-30)

The five decisions listed under "Five unresolved decisions requiring approval" above are approved using the recommended defaults, with the safeguards recorded here. Those safeguards are part of the design and are acceptance criteria, not preferences.

**D1 — `kernscan_app` role with forced RLS (approved: Option A).**

- Actual runtime permissions verified, not declared: `scripts/verify-rls.mjs` connects as `kernscan_app` and runs real statements against the migrated database — no `app.user_id` → zero rows; with `select set_config('app.user_id', <uuid>, true)` → only that user's rows; insert/update with another `user_id` rejected; `alter table … disable row level security`, `create table`, `drop table`, and archive reads denied; `rolbypassrls`, `rolsuper`, `rolcreaterole`, `rolcreatedb` all false; no tenant table owned by the runtime role.
- Transaction-local context: `api/_lib/tenantDb.js` `withUser(userId, queries)` runs one non-interactive transaction batch on the existing `neon()` HTTP client (created at `api/_lib/db.js:24`) with `select set_config('app.user_id', $1, true)` as the **first** statement. Forbidden: session-level `SET`, `set_config(..., false)`, or any tenant query without context. Missing or blank `userId` throws — never "no filter".
- Connection-pooling isolation: the HTTP client at `api/_lib/db.js:24` is stateless per query and `set_config(..., true)` dies at commit. Any interactive transaction must use `Pool`/`Client` with `begin … commit … release()` in `finally`, never retained across requests. `tests/tenant-db.test.js` must prove two sequential batches see only their own rows and a batch without `set_config` sees zero.
- Fail closed: the runtime caches `select current_user, rolbypassrls`; if the session is not `kernscan_app` or has `rolbypassrls`, tenant endpoints return `503 TENANT_UNAVAILABLE`; there is no fallback to the owner connection. `/api/health` adds `rls: "enabled" | "disabled" | "unknown"` from the real check.

**D2 — Verified-email, no-account reports (approved: Option A).**

- Email-delivered full report (inline fallback) only; zero rows written to `findings`, `finding_verifications`, `finding_events`, `scans`. No anonymous tenant rows, no claim flow; signup requires rescan.
- The no-account principal is not a tenant: a short-lived signed principal derived from the verified-email proof and the normalized host authorizes one ownership challenge and one report for that host, and is never used as `user_id`. The design body (§4.4) specifies a short-lived anonymous principal token; the exact derivation formula is an implementation detail of P-8 and does not change the zero-persistence rule.
- Tests must prove zero rows in all four tenant tables after a full no-account flow while the report still contains all findings; preview-cache rules (§4.6) are unchanged.

**D3 — Ownership grants (approved: Option A, challenge TTL 15 minutes, grant TTL 24 hours, immediate revocation, DNS loss stops renewal).**

- Current code (for contrast): the token is a 24-hex-character slice of a random UUID (`api/_lib/ownership.js:25`), is not stored or hashed and is not one-time; the 1-hour TTL constant (`api/_lib/ownership.js:15`) is only returned as `ttlSeconds` (`api/_lib/ownership.js:28`) and is neither persisted nor checked on verify; verification matches with `data.includes(token) || data === token` (`api/_lib/ownership.js:66`), a substring test.
- Proposed token: `ksv_` + 32 lowercase hex (128 bits from `crypto.randomBytes(16)`), shown once, stored only as SHA-256 with a unique index, bound to owner identity and normalized host, 15-minute expiry, `consumed_at` set in the same transaction that creates the grant, verify attempts locked at 10.
- Proposed verification: format check `^ksv_[0-9a-f]{32}$` before any DNS lookup; **exact** TXT match replaces the substring test at `api/_lib/ownership.js:66`; expiry enforced in SQL (`expires_at > now()`) on every challenge and grant read, not merely echoed.
- Proposed grant: `domain_grants` with normalized host (lowercase, IDNA, trailing dot removed), `verified_at`, `expires_at = verified_at + 24 hours`, `revoked_at`, `last_dns_check_at`, `dns_state`, unique active grant per (owner, host). Authorization requires an unrevoked, unexpired grant for the **exact** host; no subdomain/parent inheritance.
- Renewal requires a fresh issue + TXT verify; success extends `verified_at`/`expires_at` by 24 h and writes an audit row.
- DNS loss: checked at verify and renewal; an optional lazy recheck at most hourly records `dns_state` and sets stale without shortening the live 24 h TTL; DNS loss blocks renewal; no automatic revocation before expiry; revocation is explicit/user-driven and immediate (no cache, or a keyed cache invalidated on revoke).
- Rate limits via `hitLimit` on issue and verify.

**D4 — Legacy archive (approved: Option A, 90-day retention, explicit auditable cleanup).**

- `findings_legacy_archive`, `finding_verifications_legacy_archive`, `scans_legacy_archive`: live columns + `archived_at`, `archive_batch`; owned by the migration/owner role; RLS enabled with zero policies; no `select`/`insert`/`update`/`delete` grant to `kernscan_app`. Only the owner role can read them, for support/audit.
- Legacy rows (every `findings`, child `finding_verifications`, `scans` row with `user_id is null`) are moved in the `0004` migration transaction: copy → delete from live only the copied rows → verify counts → add `not null` constraints. The copy is idempotent and keyed by `archive_batch`.
- Retention: 90 days from `archived_at`. Purge is a separate, explicit, owner-role-only statement/job that deletes rows `where archived_at < now() - interval '90 days'` and writes an audit row (batch id, table, row count, actor, timestamp). Purge is never part of rollback and never runs automatically inside a deploy.
- Acceptance: after `0004`, live tables have zero null-owner rows; `kernscan_app` gets permission denied on every archive table; the purge job's audit row exists for every purge batch.

**D5 — Quota migration, email → user_id (approved: Option A, 7-day max-of-both-buckets transition).**

- Buckets: old `deep:email:<verified email>`, `deep:ip:<ip>`; new `deep:user:<user_id>` (signed-in) and `deep:anon:<principal>` (no-account verified flow). `deep:ip:<ip>` stays as a network safety cap.
- During the 7-day window after deploy (`QUOTA_TRANSITION_UNTIL`, set at cutover): a signed-in request reads `deep:user:<user_id>` and `deep:email:<email>` (when the session carries a verified email), gates on `max(used_user, used_email)` plus the IP cap, and increments **only** the new key. Old keys are never written, copied, or deleted during the window.
- No quota reset: the transition cannot lower a caller's used count, because the gate takes the maximum; a caller at the email limit stays blocked until the 24-hour rate-limit window rolls their counts, exactly as today.
- No double-counting: one request increments one bucket (the user bucket). The email bucket is read-only during the window.
- After the window: old keys are ignored (not deleted); the gate reads only the user bucket and the IP cap. If `user_id` is missing or the email bucket row is absent, the gate uses the present bucket; an unreadable bucket fails closed.
- Tests: caller with email bucket at limit and user bucket at 0 is blocked; caller with both at limit is blocked; one request increments only the user bucket; after the window the email bucket has no effect; the IP cap still applies.

**Recorded approval text (user, 2026-12-30):** D1–D5 approved using the recommended defaults, subject to the safeguards above; nothing is to be implemented until explicit authorization. This appendix is that record.

## A.2 Resolved ambiguities (A1–A9)

Each row names a place where the design body left two readings open, and the single resolution that now binds implementation. The last column names any sentence the resolution supersedes (registered again in §A.7).

| ID | Ambiguity in the design body | Resolution | Supersedes |
|---|---|---|---|
| A1 | Whether tenant queries use the stateless `neon()` HTTP client or an explicit transaction for `set_config(..., true)`. | `withUser` issues one non-interactive HTTP batch whose first statement is `select set_config('app.user_id', $1, true)`; any interactive transaction uses `Pool`/`Client` with `begin … commit … release()` in `finally`. A tenant query outside `withUser` is a programming error; a connection whose session is not `kernscan_app` fails closed. | None. |
| A2 | Who creates `kernscan_app` and where its credential lives. | The migration/owner role (`DATABASE_URL`, used only by `npm run db:migrate`) creates or rotates the role; the password is generated outside the repo and stored only in Vercel env (and Neon), never in a migration file, SQL literal, log, or fixture. The runtime reads only `DATABASE_URL_APP`. Rotation = `alter role … password` by the owner role + env update + redeploy. | None. |
| **A3** | **Order of role provisioning vs RLS enablement.** §3.10 orders "enable/force RLS → create non-owner role and grants", while §3.3 requires the non-owner role to exist and be granted before the RLS-enabled schema goes live. | **Newer decision (A3): role and grants first, then RLS.** In the `0005` migration transaction: create/verify `kernscan_app`, grant `usage on schema public` and `select/insert/update/delete` on tenant tables and `select` on reference tables, confirm it owns no table; then `enable row level security` and `force row level security` on all tenant tables and create the policies; commit. The runtime then switches to `DATABASE_URL_APP`. The §3.10 order is superseded. | §3.10 forward order. |
| A4 | Whether the owner role can read archive tables and how purge is authorized. | Owner role only; no policy for `kernscan_app`; purge is a separate explicit job after 90 days with an audit row per batch. No `delete` grant to the app role on archive tables, ever. | None. |
| A5 | What exactly a no-account principal is and where it is stored. | A short-lived signed token derived from the verified-email proof + normalized host; stored only as a SHA-256 hash in `ownership_challenges.principal_id` / `domain_grants.principal_id`; never a `user_id`, never persisted to tenant tables; fixed formula is a P-8 implementation detail. | None. |
| A6 | Whether the optional hourly DNS recheck can shorten a grant or revoke automatically. | No. The recheck records `last_dns_check_at`/`dns_state` and blocks renewal (`dns_stale`); it never shortens the 24 h TTL and never auto-revokes. DNS loss stops renewal; expiry ends the grant; explicit revocation (user action) is immediate and has no cache. | Wording in §5.3 that could read as an active recheck affecting the live TTL. |
| A7 | Whether the 7-day quota transition copies or deletes old buckets. | Neither. Read both, gate on the maximum plus the IP cap, increment only the user key; after 7 days old keys are ignored and left in place. | The garbled sentence in §4.5 ("… and email the old email key to the user? No: …"). |
| A8 | What happens when `DATABASE_URL_APP` is missing or the runtime is not `kernscan_app`. | Fail closed: tenant endpoints return `503 TENANT_UNAVAILABLE`; there is no fallback to the owner connection; `/api/health` reports the real check (`enabled`/`disabled`/`unknown`) and the readiness check must be green before traffic. | §3.3 sentence "the app still applies application-layer `user_id` predicates, but the deployment is considered non-compliant and health should report `rls: "disabled"`". |
| **A9** | **Whether the old token/verification path is kept behind a toggle during rollback.** §5.10 requires "`SCAN_AUTH_V2` must remain on", implying the insecure path stays in the binary. | **Newer decision (A9): no runtime toggle.** The old substring/inline-token path is deleted from the code; there is no flag that can re-enable it. The rollback fence is the database (RLS + non-owner role + `not null` owner columns): an application rollback restores old code, but old unscoped queries under `kernscan_app` return zero rows and old owner-less writes are rejected. "Redeploy the previous build" therefore means only a build that already has the old token code removed, or, for an emergency revert to a pre-removal build, that build runs against the RLS-protected schema and degrades closed (no findings, scans denied) rather than leaking. The `SCAN_AUTH_V2` sentence in §5.10 is superseded. | §5.10 "`SCAN_AUTH_V2` must remain on … not toggled back". |

## A.3 Final implementation plan (P-1 … P-10)

> **Superseded in full — see §A.7 items 10–11, 23, 26 and §C.3.** The definitive phase deliverables/dependencies are in §C.3; the table and parallel-execution paragraph below are historical and must not be used to schedule P-2 with P-10. P-10 depends on P-2.

Each phase is independently shippable and leaves the gates (test, lint, build, preview QA) green. Phases are dependency-ordered; P-2, P-3, P-4, P-5, and P-10 may run in parallel with each other, but not out of order with P-1 or P-6. **No phase is authorized by this document.** P-1 is the first unit and requires explicit authorization before any file is written.

| Phase | Scope (sections) | Deliverables | Depends on | Exit criteria / rollback |
|---|---|---|---|---|
| **P-1** | Schema baseline + versioned migrations (Section 6) | `db/migrations/0001_init.sql`, `0002_findings.sql`; `scripts/db-migrate.mjs` ledger + checksum + transaction + dry-run; `api/_lib/schema.js` DDL removed; `api/_lib/schemaManifest.js`; tests | — | Fresh DB migrates to manifest; existing DB migrates idempotently; re-run applies zero statements; checksum drift fails. Rollback: forward-only; restore from backup only for catastrophe. |
| **P-2** | Scoring catalogue + coverage (Section 1) | `api/_lib/scoringCatalogue.js`; mirrored catalogue in Node/Python; `tests/fixtures/scoring/**`; `tests/scoring.test.js` | P-1 (for `scoring_version` column) | All golden fixtures identical Node/Python; missing/error check lowers coverage and withholds grade; unknown rule cannot change score. Rollback: additive response fields, previous build ignores them. |
| **P-3** | TLS + pinned DNS + safe fetch (Section 2) | `api/_lib/safeFetch.js`; `api/_lib/tls.js` `rejectUnauthorized: true`; `api/_lib/scanCore.js` pinned lookup; `tests/tls.test.js`, `tests/ssrf.test.js` | — | No connection to a non-public address after resolution (incl. redirects, IPv6, mapped IPv6, mixed answers); failed handshake is a failed check; hostname mismatch rejected even with a valid chain. Rollback: revert deploy; no schema. |
| **P-4** | CWE map (Section 8) | `api/_lib/findings.js` CWE map + `tests/cwe-map.test.js` | — | No `CWE-...` placeholder; no CWE-352 on mail rules. Rollback: constant revert. |
| **P-5** | API surface, error envelope, docs (Section 9) | Route tables; `api/_lib/errors.js`; `tests/api-surface.test.js`, `tests/api-errors.test.js`; docs endpoint/action pages | — | Endpoint count ≤ 12; docs match routes; one error envelope. Rollback: revert deploy; docs follow. |
| **P-6** | Findings ownership, archive, RLS, non-owner role (Section 3; D1, D4, A3, A8) | `0003_ownership.sql` (tables), `0004_findings_ownership.sql` (archive + `user_id` + composite keys), `0005_rls.sql` (role + grants + RLS policies); `api/_lib/tenantDb.js`; scoped functions in `api/_lib/findings.js`, `api/scan.js`; `api/_lib/db.js`; `scripts/verify-rls.mjs`; `api/health.js` rls field; tests | P-1 | `verify-rls.mjs` passes; cross-tenant 404; zero null owners in live tables; archive unreadable by app role; old unscoped query under app role returns zero rows. Rollback: **forward-only** — never drop role/RLS/columns/archive; app revert only (see §A.7 A9). |
| **P-7** | Finding lifecycle state machine + verification (Section 7) | `api/_lib/findingState.js`; `finding_events`; owner-scoped transitions and verification records; 409 on invalid transition; tests | P-6 | `verified_fixed` requires passed verification; invalid transitions 409; cross-user 404; events recorded. Rollback: revert deploy; additive tables remain. |
| **P-8** | Ownership tokens + grants (Section 5; D3, A5, A6) | Ownership tables as numbered in §A.4; `api/_lib/ownership.js` rewrite (format, SHA-256, 15 min, single-use, exact TXT); `api/ownership.js` `issue`/`verify`/`revoke`; `api/scan.js` grant gate; anonymous principal derivation; tests | P-1, P-6 | Token format/hash/TTL/single-use/exact-match tests; grant 24 h, renewal by fresh challenge, revoke immediate; DNS loss blocks renewal; substring TXT fails. Rollback: tables retained; old token path deleted (A9) — no toggle. |
| **P-9** | Full-scan authorization gate + quota transition (Section 4; D2, D5, A7) | `api/_lib/authorization.js`; scan depth matrix; preview-cache guard; `api/_lib/deepQuota.js` dual-bucket read; no-account report flow with zero persistence; tests | P-5, P-6, P-8 | Anonymous/no-grant premium/deep/full denied before probes; preview cannot be promoted; no-account flow writes zero tenant rows; quota max-of-buckets blocks, writes only user key; after window old keys ignored. Rollback: revert deploy; keys untouched; the grant gate introduced by P-8 remains. |
| **P-10** | Scanner accuracy + Node/Python parity (Section 10) | `packages/kernscan/rules.json`; fixtures; heuristic fixes; `tests/scanner-parity.test.js`; `src/lib/githubScan.js` alignment | P-2 | Parity fixtures identical; heuristic false positives covered by fixtures; rule ids aligned. Rollback: revert deploy; catalogue version bump. |
| **Cutover** | Gates + RLS verification + promotion (§A.4, §A.5) | — | P-1…P-10 | Full gates green; `verify-rls.mjs` passes in staging with app role, then production; health shows `rls: "enabled"`; backup taken before `0004`. Rollback path documented and rehearsed: revert app deploy, keep schema/role. |

## A.4 Exact migration sequence

> **Superseded in full — see §A.7 items 12, 20–22, 24, 26 and §C.1/§C.2.** Do not execute this six-file sequence. It enables RLS before proving the tenant-aware runtime is live on `kernscan_app` and grants tenant DML before RLS; the definitive seven-file sequence and privileged-session cutover gate are in Appendix C.

Run by the migration/owner role (`DATABASE_URL`), never by the runtime. Numbered files in `db/migrations/`, applied in filename order, each in one transaction, checksum recorded in `schema_migrations`. On an existing production database `0001`/`0002` are idempotent and record themselves without changing data.

0. **Pre-flight (no schema change).** Confirm branch/commit; confirm a fresh backup with `scripts/backup-db.sh`; record baseline counts `select count(*) from findings`, `finding_verifications`, `scans` (for post-migration reconciliation); confirm no deployment in progress.
1. **`0001_init.sql`** — `create table if not exists` for `scans, leads, rate_limits, subscribers, users, sessions, vitals` and `schema_migrations`; `schema_migrations` primary key `version text`, with `applied_at`, `checksum`.
2. **`0002_findings.sql`** — `findings`, `finding_verifications` (existing columns and indexes, `if not exists`), moved out of `api/_lib/schema.js` into versioned SQL.
3. **`0003_ownership.sql`** — `ownership_challenges`, `domain_grants`, indexes on `(token_hash)`, `(user_id, host)`, `(principal_id, host)`, `(expires_at)`; no data change to existing tables.
4. **`0004_findings_ownership.sql`** — in one transaction: create `*_legacy_archive` (`like` + `archived_at`, `archive_batch`); copy all `findings` where `user_id is null`, their `finding_verifications`, and `scans` where `user_id is null` into the archives with a batch id; reconcile copy counts against pre-flight counts; delete only copied rows from the live tables; add `user_id` to `findings`/`finding_verifications`/`scans` and `finding_events`; set `not null` where the table must have an owner; add unique `(id, user_id)` on `findings`, composite unique `(user_id, asset, rule, fingerprint)`, composite FKs `(finding_id, user_id)`; add `scans.scoring_version`. RLS for these tables is enabled with policies in the next file, so no window exists in which a non-owner role can read them without a policy (the app role has no grant on them until `0005`).
5. **`0005_rls.sql`** — per **A3**, in one transaction: create role `kernscan_app` if absent (password set by the operator outside the repo), `grant usage on schema public`, `grant select, insert, update, delete on <tenant tables>` and `grant select on <reference tables>`, `revoke all on <archive tables>` from `kernscan_app`, verify the role owns nothing; then `alter table … enable row level security` and `force row level security` on `findings`, `finding_verifications`, `finding_events`, tenant `scans`; create `using (user_id = current_setting('app.user_id', true)::uuid) with check (user_id = current_setting('app.user_id', true)::uuid)` policies.
6. **Provision the runtime credential.** Set `DATABASE_URL_APP` in Vercel (preview + production) to the `kernscan_app` connection string; set `QUOTA_TRANSITION_UNTIL = <cutover + 7 days>`; keep `DATABASE_URL` scoped to the migration job only (never exposed to runtime). No secret is committed.
7. **Deploy the application build** (P-1…P-10 as merged). The runtime refuses tenant requests with `503 TENANT_UNAVAILABLE` if its session is not `kernscan_app` or has `rolbypassrls` (A8).
8. **Verify.** `node scripts/verify-rls.mjs` against production; `GET /api/health` reports `rls: "enabled"`; smoke: scan → findings list → cross-user 404 check with two test accounts (created for the test and removed afterwards).
9. **Day-7 step.** After `QUOTA_TRANSITION_UNTIL`, confirm the quota gate reads only user buckets; leave old `rate_limits` rows in place.
10. **Day-90 step (separate, explicit).** Owner-role purge job deletes archive rows older than 90 days, writes one audit row per batch, and is run only on explicit operator action.

**Rollback is forward-only.** Never drop `user_id`, composite keys, RLS policies, `kernscan_app`, or archive tables. Application rollback = redeploy the previous build against the same schema; the database enforces the fence (old unscoped queries under `kernscan_app` return zero rows; owner-less writes are rejected). Restore from backup only for catastrophic failure, and after restore re-run forward migrations to the same version. Archive restore/purge are never part of rollback.

## A.5 Deployment prerequisites

> **Superseded in full — see §A.7 items 13, 22, 24, 26 and §C.2/§C.4/§C.5.** This ordering predates the owner-session termination gate and is not executable. The definitive cutover prerequisites, ordering, verification, and rollback constraints are in Appendix C.

- **Database role (D1/A2/A3):** `kernscan_app` exists, is non-owner, lacks `bypassrls`/`rolsuper`/`rolcreaterole`/`rolcreatedb`, has the exact grants from `0005`, and owns no table. Created by the owner role before the RLS-enabled schema is exposed; verified by `scripts/verify-rls.mjs`.
- **Environment (Vercel):** `DATABASE_URL_APP` (runtime, `kernscan_app`); `DATABASE_URL` (migration/owner only, not in runtime scope, or a separate protected env/secret); `QUOTA_TRANSITION_UNTIL` (ISO timestamp = cutover + 7 days). No credential is in the repository, a migration file, a fixture, or a log.
- **Backup:** `scripts/backup-db.sh` completed and its restore path confirmed before `0004`/`0005`.
- **Ordering on cutover day:** backup → `db:migrate` (owner) → verify role/grants → set env → deploy build → `verify-rls.mjs` in production → `/api/health` `rls: "enabled"` → smoke checks with one test account (removed after) → announce cutover start / set `QUOTA_TRANSITION_UNTIL`.
- **Verification commands (proposed, to be run at cutover and rehearsed in staging):** `node scripts/verify-rls.mjs` (connects as `kernscan_app`; must report no context → zero rows, foreign `user_id` insert rejected, DDL/archive denied, role flags false); `npm.cmd test -- --run`; `node node_modules/eslint/bin/eslint.js .`; `npm.cmd run build`. These are described, not executed, in this revision.
- **Rollback readiness:** the previous build is deployable as-is (Vercel rollback); the database fence stays in place; the rollback procedure (revert deploy, keep schema/role, verify health) is rehearsed in staging before production cutover.
- **Known blockers outside code:** Vercel env access and the owner-role database credential are held by the operator; without them the cutover cannot be completed, and the runtime stays fail-closed (`rls: "disabled"` → `503`) by design.

## A.6 Final implementation-readiness verdict

> **Superseded — see §A.7 items 26–27 and §C.7.** This verdict is historical. Production cutover is blocked until the Appendix C hard gates are evidenced; implementation is not authorized.

**The Phase 0 design is complete and implementation-ready.** D1–D5 are approved with the safeguards recorded in §A.1; the remaining ambiguities A1–A9 are resolved in §A.2, including A3 (role and grants before RLS) and A9 (no `SCAN_AUTH_V2` toggle; the rollback fence is the database). Sections 1–14 remain valid except for the specific sentences superseded in §A.7.

**Implementation has not started and is not authorized by this revision.** P-1 is the first unit and requires explicit authorization; nothing below P-1 should be started before P-1 is merged and its gates are green.

## A.7 Superseded statements register

Statements in the body above that are replaced by this appendix (the body is preserved unchanged for history; these are the only deviations an implementer may rely on):

1. §3.3, D1 paragraph ("If `DATABASE_URL_APP` is not configured, the app still applies application-layer `user_id` predicates, but the deployment is considered non-compliant and health should report `rls: "disabled"`") → replaced by §A.2 A8 / A.1 D1: fail closed with `503 TENANT_UNAVAILABLE`; no fallback; health reports the real check.
2. §3.10 forward order ("enable/force RLS → create non-owner role and grants") → replaced by §A.2 A3 / §A.4 step 5: role and grants first, then RLS, in one transaction.
3. §5.10 ("`SCAN_AUTH_V2` must remain on … not toggled back") → replaced by §A.2 A9: the old token path is deleted, no toggle exists; rollback safety comes from the database fence.
4. §4.5 sentence ("… and email the old email key to the user? No: simply read both rows …") → replaced by §A.1 D5 / §A.2 A7: read both, gate on the maximum plus the IP cap, write only the user key; after 7 days old keys are ignored.
5. "Five unresolved decisions requiring approval" → resolved and recorded in §A.1; retained as history.
6. Pre-approval defaults such as "Default: A" and §5.3's "optional hourly lazy DNS recheck" wording → now binding via §A.1 D3 and §A.2 A6 (recheck records state and blocks renewal; never shortens the TTL or auto-revokes).
7. §6.3 item 3 and §6.4 migration filenames (specifically the list "`0001_init.sql`, `0002_findings.sql`, `0003_ownership.sql`, `0004_rls.sql`", and §6.4's implication that `0003_ownership.sql` covers Section 3 ownership) → replaced by §B.1: the definitive sequence is `0001_init.sql`, `0002_findings.sql`, `0003_ownership.sql`, `0004_findings_ownership_expand.sql`, `0005_app_role_grants.sql`, `0006_findings_ownership_enforce.sql`. `0003_ownership.sql` is the Section 5 grant/challenge tables; `0004_rls.sql` does not exist.
8. The consolidated "Database migration plan" steps 1–6 and "Safe application and database rollback strategy" → replaced by §B.1, §B.2 and §B.4 (six-migration sequence, post-deploy enforcement gate, tenant-aware-only rollback).
9. §A.1 D4 ("moved in the `0004` migration transaction ... add `not null` constraints", and acceptance "after `0004`, live tables have zero null-owner rows") → replaced by §B.1: `0004_findings_ownership_expand.sql` only creates archives/copies legacy rows and adds nullable columns; deletion of copied legacy rows, zero-null-owner verification, `not null` constraints, composite FKs and archive-role denial are enforced in `0006_findings_ownership_enforce.sql`.
10. §A.2 A3 ("role and grants first, then RLS, in one transaction" in `0005`) → replaced by §B.1/§B.2: `0005_app_role_grants.sql` creates and grants `kernscan_app` without enabling live-table RLS; `0006_findings_ownership_enforce.sql` enables and forces RLS only after the tenant-aware build is live on `kernscan_app`. Role-before-RLS is preserved; they are no longer in the same migration transaction.
11. §A.3 phase table rows P-1, P-2, P-6, P-8 and Cutover, and the A.3 dependency paragraph → replaced by §B.3 (definitive deliverables and dependencies; `0006` is applied only at the post-deploy cutover gate).
12. §A.4 steps 4–8 and its "Rollback is forward-only" paragraph → replaced by §B.1/§B.2/§B.4 (expand/role before runtime switch; enforce after switch; no owner-credential runtime rollback).
13. §A.5 "Ordering on cutover day", backup-before-`0004`/`0005`, and "Rollback readiness" → replaced by §B.4 (backup before `0004` and again before `0006`; deployment switch and owner-credential invalidation before `0006`; rollback limited to tenant-aware builds).
14. §3.10 forward order ("... enable/force RLS → create non-owner role and grants → switch runtime to `DATABASE_URL_APP`") → replaced by §B.2: expand/archive and app-role provisioning, then runtime switch to `kernscan_app`, then enforcement of `not null`, composite FKs and RLS.
15. Ad hoc migration names in §3.4 (`db/migrations/2026-12-30-01-findings-ownership.sql`), §5.4 (`db/migrations/…-ownership-grants.sql`) and the consolidated file inventory (`0004_rls.sql`) → replaced by §B.1 filenames.
16. Any statement that application rollback may redeploy "the previous build" without qualification, and "backup before `0004`/`0005`" → replaced by §B.4: only a tenant-aware build using `DATABASE_URL_APP`/`kernscan_app` may be redeployed; a pre-cutover owner-credential build must never be restored; take a fresh backup before both `0004` and `0006`.

**Appendix C additions (2026-12-31).** The following entries register the supersession of Appendix B and earlier statements by Appendix C. Items 7–16 above are themselves historical where they point to Appendix B; Appendix C is definitive.

17. §12 item 10 ("Scanner parity ... Independent; can run in parallel with 2–9") → corrected in place and replaced by §C.3: P-10 depends on P-2 and must not run in parallel with P-2.
18. §6.4 and the consolidated affected-file inventory's six-file references and `0004_rls.sql` → replaced by §C.1's seven-file sequence: `0001_init.sql`, `0002_findings.sql`, `0003_ownership.sql`, `0004_findings_ownership_expand.sql`, `0005_app_role_provision.sql`, `0006_findings_ownership_enforce.sql`, `0007_rls_enforce.sql`.
19. Ad hoc migration names in §3.4 (`db/migrations/2026-12-30-01-findings-ownership.sql`) and §5.4 (`db/migrations/…-ownership-grants.sql`) → historical; replaced by §C.1 filenames.
20. Appendix B.1's six-file sequence, `0005_app_role_grants.sql`, and its grant of tenant DML before RLS → replaced by §C.1: `0005_app_role_provision.sql` grants no tenant DML; tenant DML is granted only inside `0007_rls_enforce.sql` in the same transaction that enables and forces RLS.
21. Appendix B.1's `0006_findings_ownership_enforce.sql` combining ownership constraints and RLS → replaced by §C.1: `0006_findings_ownership_enforce.sql` enforces ownership constraints only; `0007_rls_enforce.sql` enforces grants and RLS.
22. Appendix B.2's Phase 2 promotion/password-rotation procedure → replaced by §C.2: pre-deployment `kernscan_app` credential verification; explicit retirement of old deployments; owner credential rotation for the migration operator only; termination of all owner/privileged sessions; `pg_stat_activity` evidence before `0006`/`0007`.
23. Appendix B.3's phase deliverables/dependencies and its Cutover row (`0006` only) → replaced by §C.3: P-6 authors `0003`–`0007`; Cutover applies `0006` and `0007` after the Phase 2 gate; P-10 strictly follows P-2.
24. Appendix B.4's deployment prerequisites, verification, and rollback → replaced by §C.4 and §C.5.
25. Appendix B.5's statement "No active contradiction remains" → replaced by §C.6 and §C.7.
26. §A.3 parallel-execution paragraph, §A.4 sequence/rollback, §A.5 ordering/rollback readiness, and §A.6 "implementation-ready" verdict → replaced by §C.2, §C.3, §C.4, §C.5, and §C.7.
27. Any remaining unannotated historical statement that an owner/privileged runtime connection is protected by RLS, that a six-file sequence is definitive, or that P-2 and P-10 may run in parallel → superseded by Appendix C; register any newly discovered instance before implementation.
28. The earlier Appendix C `0006` key `(user_id, asset_key, rule_key, fingerprint)` → corrected to `(user_id, asset, rule, fingerprint)`. Baseline columns are `asset` and `rule`; `fingerprint` is new. No column rename is authorized. See §C.9.1.
29. Earlier generic "no tenant DML" statements that left authentication, health, and operational endpoints undefined between `0005` and `0007` → superseded by §C.1, §C.2, and §C.9.2: `0005` grants only `CONNECT`/schema `USAGE`, revokes all table/sequence/function/default-ACL privileges, and every endpoint category has an exact `503` code (health is catalog-only).
30. The earlier `0007` blanket grant of `select/insert/update/delete` on tenant tables and `select` on reference tables → superseded by the least-privilege table matrix in §C.9.2; auth/session DML is available only after `0007`, and archives/`schema_migrations`/`TRUNCATE`/`REFERENCES`/`TRIGGER` are denied.
31. Any earlier implication that transaction-local `app.user_id` is an unforgeable identity boundary or that RLS stops arbitrary SQL under `kernscan_app` → superseded by the threat model in §C.7 and §C.9.3; the GUC is query-routing context only.
32. Earlier archive text that omitted copy/delete order and reconciliation against actual FKs → superseded by §C.9.4: copy `scans → findings → finding_verifications → finding_events`; delete child-first only after archive verification; preserve IDs and `scan_id`/`finding_id`; abort on any mismatch.
33. Earlier verification limited to `kernscan_app` flags and ownership → superseded by §C.4 and §C.9.5, requiring membership-path, `SET ROLE`, inherited privilege, privileged-function, default-ACL, and exact grant checks in both `--pre` and `--post` modes.
34. Earlier `0004` text that copied rows using `user_id is null` before adding `user_id` → superseded by §C.1 and §C.9.4: nullable `user_id`/`fingerprint` columns are added first; archive tables contain nullable `user_id` and (`findings_legacy_archive` only) nullable `fingerprint`; baseline rows are archived as null-owner records with original IDs and relationships.
35. Earlier wording that `0004`/`0006` are one transaction and that an exception rolls back both → superseded by §C.1, §C.2, §C.5, and §C.9.4: both migrations are independently atomic; a failed `0006` leaves committed `0004` expansion/archive copies and live rows intact; no deletion occurs before all `0006` checks pass.
36. Every earlier table/schema/database/function privilege check that passed the pseudo-role name `public` as a role argument → superseded by §C.4, §C.9.2, and §C.9.5: use `aclexplode` and grantee OID `0`, separating effective, direct, inherited-membership, and PUBLIC privileges.
37. Earlier function privilege text that allowed a conditional extension `EXECUTE` while expecting zero executable non-built-in functions → superseded by §C.9.2 and §C.9.5: the explicit allowlist is empty by default, exact-signature and extension-owned, non-`SECURITY DEFINER`, never PUBLIC, and rejects unexpected grants.
38. Earlier "repeat for each table" archive instructions → superseded by §C.9.4, which contains explicit per-table checks for all four archive tables.
39. Any assumption that the verifier can use catalog features or privilege types newer than PostgreSQL 15 → superseded by §C.9.8: minimum PostgreSQL 15, with only PG15-compatible catalog queries and privilege types (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`; no `MAINTAIN`).

**Appendix C additions (Findings 11–13, 2027-01-01).**

40. The unconditional `pg_has_role('kernscan_app', r.oid, 'SET')` capability query (and any assumption that a single `SET ROLE` capability check works on every supported server) → superseded by §C.9.5, §C.9.8, and §C.1 (`0007`): `'SET'` is PostgreSQL 16+ only; PostgreSQL 15 uses `'MEMBER'`; both versions read `server_version_num`, abort below `150000`, run the recursive `pg_auth_members` closure unconditionally, and preserve the zero-membership posture without weakening it.
41. The §C.9.5 `create temp table function_allowlist (...) on commit drop` and every `pg_temp.function_allowlist` reference → superseded by §C.9.5: the allowlist is a statement-scoped inline `function_allowlist` CTE rendered from the verifier's single configured array (empty by default), with exact schema/name/identity-arguments matching, extension ownership, non-`SECURITY DEFINER`, no `PUBLIC` `EXECUTE`, and `TEMP=false` all preserved; no session-dependent temporary table exists and every statement is correct under autocommit.
42. The §C.9.4 wording that "any failure count above zero, any mismatch, or any unexpected row raises an exception" is the whole archive verification mechanism (and any reading of it that lets an omitted or unrecorded check pass) → superseded by §C.9.4: explicit `archive_required_assertions` and `archive_assertion_results` tables, a named required-assertion registry with hard-coded gate counts (`pre_copy` 3, `pre_delete` 28, `post_delete` 9), and gates that pass only when every registered assertion has recorded `passed = true`; `0004` and `0006` remain independent transactions.


---

# Appendix B — Revision 2026-12-30: definitive migration sequence and fail-closed cutover

This revision is design-only and supersedes the inconsistent migration references and the unsafe RLS cutover described earlier. Original text is retained; §A.7 items 7–16 register every superseded statement. No implementation is authorized by this appendix.

## B.1 Definitive migration sequence

The runner applies files in lexical order from `db/migrations/` using the owner/migration credential. There are six files and no `0004_rls.sql`.

| File | Purpose | Live-table enforcement? |
|---|---|---|
| `0001_init.sql` | Baseline `users`, `sessions`, existing scan/reference schema, idempotent. | None. |
| `0002_findings.sql` | `findings`, `finding_verifications`, and Section 1's additive scan columns (`scans.scoring_version`, `scans.coverage`, `scans.complete`). | None. |
| `0003_ownership.sql` | Section 5 ownership tables and indexes: `ownership_challenges`, `domain_grants`. | None. |
| `0004_findings_ownership_expand.sql` | Non-destructive expansion: create `*_legacy_archive` tables (RLS enabled, no policies, no grants to app role); copy existing null-owner legacy rows into archives without deleting live rows; add nullable `user_id` to `findings`, `finding_verifications`, and `scans`; create `finding_events` with nullable `user_id`; add non-rejecting indexes/unique keys where old writes remain valid. | No. No `not null`, no live-table RLS, no composite FK that rejects pre-cutover writes. |
| `0005_app_role_grants.sql` | Create `kernscan_app` as a non-owner, non-`BYPASSRLS` role with no object ownership; grant schema usage, DML on tenant tables, select on reference tables, and revoke all archive-table access. Role starts `NOLOGIN`; operator enables `LOGIN` and sets its password from the secret store only at the runtime-switch step. | No live-table RLS yet. Role/grants exist before RLS. |
| `0006_findings_ownership_enforce.sql` | Post-deploy enforcement in one transaction: re-copy any live null-owner rows created since `0004` into archives using a new idempotent batch, reconcile counts, delete only copied rows, verify zero null owners, set `not null` on tenant `user_id` columns, add composite unique `(id, user_id)` and composite FKs `(finding_id, user_id)`, then enable and force RLS with policies on `findings`, `finding_verifications`, `finding_events`, and tenant `scans`. Assert `kernscan_app` owns nothing and archive grants remain revoked. | Yes. Applied only after the cutover gate in §B.2. |

`0004` does not delete live legacy rows, so the old application continues to see them before cutover. `0006` performs the final copy/reconcile/delete and all enforcement after the old runtime is gone. `0005` grants are safe to provision before RLS because the new build refuses tenant endpoints while RLS is disabled and there is no fallback to the owner credential.

## B.2 Fail-closed cutover procedure

The invariant is: **no live-table RLS or `not null` enforcement is committed while any runtime can use the owner credential; the tenant-aware build must already be deployed on `kernscan_app`, and the old owner credential must be invalid, before `0006` runs.**

### Phase 1 — Expand and provision (old app may still run)

1. Take a fresh backup before `0004`; run `0001`–`0003`.
2. Run `0004_findings_ownership_expand.sql`. Verify archive tables exist, are inaccessible to `kernscan_app`, live rows remain, and nullable columns/tables exist. Do not run `0006`.
3. Run `0005_app_role_grants.sql`. Verify `kernscan_app` is not owner/superuser/`BYPASSRLS`, has no archive grants, and owns no objects. Leave it `NOLOGIN`.
4. Confirm the old application still uses its owner connection and remains functional during expansion. No live tenant RLS is enabled yet.

### Phase 2 — Runtime switch (before enforcement)

1. In Vercel, set `DATABASE_URL_APP` to the `kernscan_app` connection for production and preview, and remove the owner `DATABASE_URL` from all runtime scopes. Keep the owner credential only in the operator migration job/secret store, never in the app runtime.
2. Enable `LOGIN` and set `kernscan_app`'s password from the secret store outside the repository.
3. Deploy the complete tenant-aware build (P-1 through P-10). It must fail closed: require `current_user = 'kernscan_app'`, require `rolbypassrls = false`, refuse any owner fallback, and return 503 for tenant endpoints while RLS is not enabled. Health must report runtime role `kernscan_app` and RLS state `disabled`/`pending` (not ready).
4. Promote the new deployment and verify the active production deployment is the tenant-aware build, not the previous build. Verify tenant endpoints are 503/fail-closed and no old-deployment traffic is observed.
5. Rotate/invalidate the owner database credential used by every pre-cutover runtime, and update only the operator migration secret. Verify the old build can no longer connect even if an instance lingers. The old app must not be able to serve unscoped owner queries from this point onward.
6. Cutover gate: active build is tenant-aware on `kernscan_app`; runtime has no owner credential; old owner credential fails; `0005` verified; backup taken. If any gate fails, do not run `0006`; keep the app fail-closed (503) and fix the gate.

### Phase 3 — Enforce

1. Run `0006_findings_ownership_enforce.sql` with the operator owner credential only.
2. On success, RLS is forced and `kernscan_app` can serve tenant endpoints only with transaction-local `app.user_id`. The fail-closed 503 clears after health confirms RLS enabled.
3. On failure, the transaction rolls back: live RLS remains disabled and the tenant-aware build remains fail-closed 503. Fix forward; never bypass RLS or restore the old owner-connected build.

### Phase 4 — Verify and retire

Run `scripts/verify-rls.mjs` against the migrated database as `kernscan_app`; verify two-account isolation, archive denial, zero null owners, forced RLS, and app-role flags. Keep the seven-day quota transition window starting at the runtime switch, then retire legacy quota counting.

## B.3 Revised phase deliverables and dependencies

| Phase | Definitive deliverables | Dependencies |
|---|---|---|
| **P-1** | `0001_init.sql`, `0002_findings.sql` (including Section 1 scan scoring columns `scans.scoring_version`, `scans.coverage`, `scans.complete`), migration ledger/preflight/checksum. | None. |
| **P-2** | Scoring catalogue/coverage; consumes `scans.scoring_version` from `0002`. | P-1. |
| **P-3** | TLS trust-chain, hostname validation and pinned-DNS safe fetch (Section 2). Deliverables and exit criteria as in §A.3. | None. |
| **P-4** | CWE mapping (Section 8). Deliverables and exit criteria as in §A.3. | None. |
| **P-5** | API surface, error envelope and docs consistency (Section 9). Deliverables and exit criteria as in §A.3. | None. |
| **P-6** | Authors `0003_ownership.sql`, `0004_findings_ownership_expand.sql`, `0005_app_role_grants.sql`, `0006_findings_ownership_enforce.sql`; tenant DB helper, owner-scoped repository, fail-closed role/RLS check, `verify-rls`; does not apply `0006` during phase deployment. `0003` provides tables used by P-8. | P-1. |
| **P-7** | Lifecycle state machine using `finding_events` from `0004`. | P-6. |
| **P-8** | Ownership flows using `0003_ownership.sql` tables; no separate migration number. | P-1, P-6. |
| **P-9** | Full-scan authorization gate, preview-cache guard and quota transition (Section 4). | P-5, P-6, P-8. |
| **P-10** | Scanner accuracy and Node/Python parity (Section 10); consumes the catalogue from P-2. | P-2. |
| **Cutover** | Applies `0001`–`0005`, performs Phase 2 runtime switch/gate, applies `0006`, verifies, runs day-7/day-90 tasks. | P-1 through P-10 merged and staging-rehearsed. |

P-3, P-4 and P-5 have no dependencies and may start immediately; P-2 starts once P-1 is available; P-10 starts once P-2 is available; P-7, P-8 and P-9 follow P-6 (P-9 also requires P-5 and P-8). No phase may apply `0006` or enable live-table RLS before the Cutover phase.

## B.4 Deployment prerequisites, verification and rollback

**Prerequisites.** Owner migration credential available only to the migration job; `kernscan_app` created by `0005` with no ownership/`BYPASSRLS`/archive access; `DATABASE_URL_APP` configured for runtime and owner `DATABASE_URL` absent from runtime; tenant-aware build deployed before `0006`; fresh backups before `0004` and `0006`; staging rehearsal of the full Phase 1→2→3 sequence including a failed `0006` rollback.

**Verification before `0006`.** Active deployment is tenant-aware; health reports `kernscan_app` and RLS disabled/pending; tenant endpoints return 503; an old owner-credential connection fails; app role has no table ownership, no `BYPASSRLS`, and no archive grants.

**Verification after `0006`.** Health reports RLS enabled; `verify-rls.mjs` proves runtime permissions, transaction-local user context, pool isolation, cross-user denial, archive denial, zero null owners, and forced RLS; two-account smoke test passes.

**Rollback.** Forward-only at the database layer.
- Before `0006`: redeploy only a tenant-aware build configured with `DATABASE_URL_APP`/`kernscan_app`, or leave the app fail-closed 503. Never restore the pre-cutover owner-connected build or the old owner credential.
- After `0006`: keep schema, role, grants, policies and archives. Redeploy only a tenant-aware build using `kernscan_app`; if none is safe, leave fail-closed 503 and fix forward. Never disable/force-drop RLS, drop ownership columns, grant owner credentials to runtime, or re-enable archive access.
- Catastrophic backup restore: restore into a controlled database, keep runtime fail-closed, reapply `0001`–`0006` forward before serving traffic, and never run the restored database through the old owner-connected application.

## B.5 Remaining contradictions after this revision

All previously conflicting migration names and cutover statements are registered as superseded in §A.7 items 7–16. Historical body/appendix text remains for audit trail and is marked at each edited section with a pointer to this appendix. No active contradiction remains in the definitive sequence; the only residual is that unannotated prose in older sections still reflects the original design and must be read through §A.7 and Appendix B.


---

# Appendix C — Revision 2026-12-31: definitive seven-migration sequence and privileged-session cutover fence

**Design-only correction.** This revision changes no application source, migration file, environment variable, database state, or deployment. No test, build, lint, migration, scan, or deployment was run for this revision. Appendix C supersedes Appendix B and every earlier migration, cutover, dependency, rollback, or readiness statement that conflicts with it. Original text is retained for audit; §A.7 items 17–42 register the superseded instructions. No implementation is authorized by this appendix.

## C.0 Why the six-migration Appendix B was not safe enough

1. **Pre-RLS DML exposure.** Appendix B's `0005_app_role_grants.sql` granted `kernscan_app` `select/insert/update/delete` on tenant tables while live-table RLS was still disabled. The application's fail-closed `503` gate protects HTTP endpoints, but it does not protect a direct, accidental, or compromised connection using the `kernscan_app` credential: such a connection could read or mutate every tenant row before `0006`. Appendix C removes all tenant-table DML grants from `0005`; tenant DML is granted only inside the same transaction that enables and forces RLS (`0007`).
2. **Old owner-backed runtime was not proven stopped.** Appendix B promoted a new deployment and rotated the owner password, but PostgreSQL sessions already authenticated with the old password survive a password change, and old Vercel deployment URLs or warm instances can remain reachable after alias promotion. RLS does not protect a privileged connection: `BYPASSRLS` and superuser roles always bypass it, and a table owner can alter or disable it. Appendix C requires explicit old-deployment retirement, owner-credential rotation for the migration operator only, termination of every owner/privileged session, and verified `pg_stat_activity` evidence before any enforcement migration runs.
3. **Enforcement and RLS were coupled.** Appendix B combined ownership constraints and RLS in `0006`. Appendix C separates ownership-constraint enforcement (`0006`) from RLS plus tenant DML grants (`0007`), so a failed RLS transaction leaves the application fail-closed with no tenant grants rather than partially enforceable state.
4. **Dependency contradiction.** Appendix A.3's parallel-execution paragraph and §12 item 10 allowed P-10 to run in parallel with P-2/P-1–9, while the dependency table correctly requires P-10 to follow P-2. Appendix C states one graph and makes P-10 strictly dependent on P-2.

## C.1 Definitive migration sequence (seven files)

The migration runner applies files in lexical order from `db/migrations/` using the operator owner/migration credential only. The runtime never receives that credential. No migration file contains a role password. There is no `0004_rls.sql`, `0005_rls.sql`, or `0004_findings_ownership.sql`.

| File | Purpose | Live-table enforcement |
|---|---|---|
| `0001_init.sql` | Idempotent baseline for `users`, `sessions`, existing scan/reference schema, and `schema_migrations` ledger. | None. |
| `0002_findings.sql` | `findings`, `finding_verifications`, and Section 1 additive scan columns (`scans.scoring_version`, `scans.coverage`, `scans.complete`). | None. |
| `0003_ownership.sql` | Section 5 ownership tables and indexes: `ownership_challenges`, `domain_grants`. | None. |
| `0004_findings_ownership_expand.sql` | Independently atomic, copy-only expansion in this exact order: **(1)** add nullable `user_id uuid` to `scans`, `findings`, and `finding_verifications`, add nullable `fingerprint text` to `findings`, and create `finding_events` with nullable `user_id uuid`; **(2)** create explicit-column `scans_legacy_archive`, `findings_legacy_archive`, `finding_verifications_legacy_archive`, and `finding_events_legacy_archive` tables preserving every baseline source column, original PK `id`, and relationship columns, plus nullable `user_id` (all four) and nullable `fingerprint` (`findings_legacy_archive` only) as legacy evidence (RLS enabled, no policies, no app/PUBLIC grants); **(3)** lock the four live tables; **(4)** register the required C.9.4 assertions for `pre_copy` (3) and `pre_delete` (28), snapshot the candidate closure, evaluate and pass the `pre_copy` gate, then copy rows with `user_id is null` in dependency order `scans → findings → finding_verifications → finding_events`, representing every baseline row as a null-owner legacy record (`user_id = NULL`; `findings.fingerprint = NULL`) without deleting live rows; **(5)** record every `pre_delete` assertion result and pass the `pre_delete` gate before commit (`0004` has no `post_delete` gate because it performs no delete). | No `not null`, no live-table RLS, no composite FK rejecting pre-cutover writes. Archive is copy-only in this file; any failure, including any failed or missing required assertion, rolls back only `0004`. |
| `0005_app_role_provision.sql` | Create `kernscan_app` if absent as `NOLOGIN`, non-owner, non-inheriting (`NOINHERIT`), non-superuser, no `createdb`/`createrole`/`bypassrls`, owning no object, and with no role memberships; grant only `CONNECT` on the current database and schema `USAGE` on `public`; revoke `CREATE`/`TEMPORARY` on the database and `CREATE` on schema `public` from `PUBLIC` and `kernscan_app`; revoke all table, sequence, function, and default-ACL privileges from `PUBLIC` and `kernscan_app`; grant no tenant DML, no reference-table DML, no sequence rights, no `EXECUTE` on non-built-in functions, and no role memberships. | None. Role exists before RLS, but cannot access any application table or sequence. |
| `0006_findings_ownership_enforce.sql` | Independently atomic post-cutover ownership enforcement: run the C.9.4 archive procedure for every live null-owner row (including rows created since `0004`; new idempotent batch, parent-first copy, per-table reconciliation, abort on any mismatch or orphan); register the required C.9.4 assertions for `pre_copy` (3), `pre_delete` (28), and `post_delete` (9); require the `pre_copy` gate before the copy and the `pre_delete` gate before the first delete; delete children-first into `delete_log`; require the `post_delete` gate (zero null owners and exact delete counts per table) before applying any constraint; backfill `fingerprint` on retained rows using the Section 3.3 algorithm and assert none remain null; set `not null` on tenant `user_id` columns and `fingerprint`; add unique `(id, user_id)` on `findings`, per-user unique `(user_id, asset, rule, fingerprint)`, and composite FKs `(finding_id, user_id)`; verify `kernscan_app` owns nothing and has no archive grants. A failed `0006` rolls back only `0006`; committed `0004` expansion and archive copies remain, and no live row deleted by the failed transaction remains deleted. | Ownership constraints only. No tenant DML grant and no RLS yet. Applied only after the C.2 Phase 2 gate. |
| `0007_rls_enforce.sql` | Post-cutover RLS enforcement in one transaction: grant exactly the per-table privileges in C.9.2 (not a blanket tenant/reference grant), including tenant DML on `findings`, `finding_verifications`, `finding_events`, `scans`, `ownership_challenges`, and `domain_grants`; minimal auth/session and operational privileges only where required; grant conditional sequence privileges only if `pg_get_serial_sequence` proves a sequence exists. Revoke all archive, `schema_migrations`, `TRUNCATE`, `REFERENCES`, and `TRIGGER` access. Enable and force RLS on `findings`, `finding_verifications`, `finding_events`, and `scans` with `using`/`with check` policies based on transaction-local `app.user_id`; enable and force RLS on `ownership_challenges` and `domain_grants` with policies matching either authenticated `app.user_id` or server-derived no-account `app.principal_id` (Section 5/D2). Assert, in a `do` block that reads `current_setting('server_version_num')::int` and aborts below `150000`, the role flags, no ownership, no direct or indirect membership paths, no assumable role (version-branched capability: PostgreSQL 15 `MEMBER`, PostgreSQL 16+ `SET`, run via `execute format(...)` so the `SET` form is never executed on PostgreSQL 15), the exact grant matrix, and archive denial. | Yes. Least-privilege grants and forced RLS become effective atomically. Applied only after `0006` succeeds and the app remains fail-closed. |

**Column order and transaction boundaries.** In `0004`, nullable `user_id` and `fingerprint` columns are added **before** any predicate or copy references them; the copy then selects `user_id is null` against the newly added nullable columns. Archive tables contain nullable `user_id` and, for findings, nullable `fingerprint`; baseline rows are copied as null-owner legacy records with those values `NULL`. Original IDs and `scan_id`/`finding_id` values are inserted explicitly and never regenerated. `0004` is independently atomic and copy-only. `0006` is independently atomic and is the only migration that deletes copied legacy rows and imposes final ownership constraints; it deletes nothing until the `pre_delete` gate passes (every required C.9.4 assertion registered and recorded with `passed = true`), and it applies no constraint or commits unless the `post_delete` gate passes. If `0006` aborts — including on any failed or missing required assertion in either gate — its transaction rolls back, the already-committed `0004` expansion and archive copies remain intact, and live rows are unchanged (any deletes made before the failing `post_delete` check are undone by the rollback). `0007` is the only migration that grants any application-table DML to `kernscan_app`; grants and RLS commit together, so there is no interval in which the runtime role has tenant-table privileges without RLS. From `0005` until `0007` commits, `kernscan_app` has no table privileges at all and the application follows the C.2/C.9.2 pre-RLS 503 contract; health liveness uses PostgreSQL catalog information only.

## C.2 Corrected deployment and cutover order

**Invariant:** no `0006` or `0007` is applied while any runtime can connect with an owner, superuser, `BYPASSRLS`, or table-owning credential, and before a tenant-aware build is running through `kernscan_app` and returning fail-closed `503`. Enabling RLS does not protect queries made through a privileged role; the privileged runtime must be eliminated first.

### Phase 0 — Staging rehearsal

Rehearse the complete `0001`–`0007` sequence against a staging database cloned from a production-shaped backup, including: `0005` provision without DML, credential verification as `kernscan_app`, owner-session rotation and termination, failed `0006` rollback, failed `0007` rollback, and post-`0007` two-account isolation. Confirm the hosting platform can disable or retire old deployments and that the database owner role can rotate its password and terminate its other sessions. If either capability is unavailable, the production cutover is blocked; do not improvise a privileged-path exception.

### Phase 1 — Expand and provision (old owner-backed app may still run)

1. Take a fresh backup before `0004`. Apply `0001`, `0002`, and `0003`.
2. Apply `0004_findings_ownership_expand.sql`. Verify archive tables exist, `kernscan_app` cannot access them, live rows remain, and nullable columns/tables exist. Do not apply `0006` or `0007`.
3. Apply `0005_app_role_provision.sql`. Verify `kernscan_app` is `NOLOGIN`, is not an owner/superuser/`BYPASSRLS` role, owns no objects, has no direct or indirect role membership, has schema `USAGE` only, and has no table, sequence, function, default-ACL, or archive privileges (including none through `PUBLIC`). Leave it `NOLOGIN`.
4. The old owner-connected application remains functional during expansion because `0004` is additive and `0005` grants no table DML. Monitor for errors; fix forward, never by deleting archive data or dropping columns.

**Pre-RLS service contract (`0005` through successful `0007` commit).** Until `0007` commits, `kernscan_app` has no privilege on any application table (`users`, `sessions`, `rate_limits`, `leads`, `subscribers`, `vitals`, `api_metrics`, `jobs`, `idempotency_keys`, `schema_migrations`, ownership tables, tenant tables, or archives), sequence, or non-built-in function. Application behavior must be explicit and must occur before schema bootstrap or any SQL against those objects:

| Route category | Examples | Pre-`0007` response |
|---|---|---|
| Health liveness | `GET /api/health` | `200` using catalog/session queries only (`current_user`, `pg_roles`, `pg_class`/`pg_namespace`); no application-table read, insert, delete, or DDL; reports `rls: "disabled"`/`"pending"`. |
| Static assets | SPA, fonts, brand assets | Remain available; no database access. |
| Database-independent preview | Only a route explicitly classified as no-DB by P-1 and asserted by test | May remain available; otherwise fail closed with the category response below. No current route is assumed DB-independent. |
| Authentication/session/verification | `/api/auth`, session creation/read/logout, `/api/verify` | `503 AUTH_UNAVAILABLE` before SQL; no false success and no session mutation. |
| Tenant data | `/api/findings`, authenticated scan persistence/read, ownership-scoped report retrieval | `503 TENANT_UNAVAILABLE` before SQL. |
| Ownership, quota, leads, vitals, metrics, jobs, admin, checkout, webhook | `/api/ownership`, `/api/quota`, `/api/scan` lead/report persistence, `/api/vitals`, `/api/admin`, `/api/checkout`, `/api/razorpay-webhook`, `/api/jobs` | `503 DB_UNAVAILABLE` before SQL. |

Every gated response uses the Section 9 JSON envelope with the exact code above and must not fall through to a generic `500`, a permission-denied `42501`, or a success body. The runtime gate checks the catalog-only conditions (`current_user = 'kernscan_app'`, `rolbypassrls = false`, and required RLS flags enabled) before endpoint SQL; it does not treat a cached health value or a client claim as authorization.

### Phase 2 — Runtime switch and elimination of privileged runtime sessions

1. Take a fresh backup before `0006`.
2. Outside any migration file, the operator enables `LOGIN` on `kernscan_app` and sets its password from the secret store. Configure `DATABASE_URL_APP` for the runtime; do not place the owner credential in any runtime scope. Run `scripts/verify-rls.mjs --pre` as `kernscan_app`: it must confirm `current_user = 'kernscan_app'`, all privilege flags false, no object ownership, no direct or indirect role membership and no role-assumption path to any other role (version-branched capability check: `MEMBER` on PostgreSQL 15, `SET` on PostgreSQL 16+; C.9.5), no table/sequence/function privileges, no default-ACL grants, no archive access, and RLS still disabled. Expected results are exact per C.9.5; any unexpected effective privilege or membership path fails the gate.
3. Deploy the complete tenant-aware build (P-1 through P-10) first as a non-production/preview deployment using `DATABASE_URL_APP` and no owner credential. It must require `current_user = 'kernscan_app'`, require `rolbypassrls = false`, refuse any owner fallback, and return `503 TENANT_UNAVAILABLE` for tenant endpoints while RLS is not enabled. Verify health reports runtime role `kernscan_app` and `rls: "disabled"`/`"pending"`, and tenant endpoints return `503`. This proves the tenant-aware application runs through the non-owner role before RLS enforcement.
4. Remove the owner `DATABASE_URL` from every runtime environment scope, including production and preview. Promote the tenant-aware deployment to the production alias. Retire or disable every previous production and preview deployment that could still use an owner credential. Confirm production traffic reaches only the tenant-aware deployment and old deployment request counts are zero.
5. Rotate the owner/migration database credential that the pre-cutover runtime held; update only the operator migration secret. PostgreSQL does not close existing sessions merely because a password changed, so also terminate every session authenticated as the owner/migration role and every role with `rolbypassrls`, superuser, or table ownership, except the operator's current migration connection. Verify via `pg_stat_activity` that no application or old-deployment session remains under any privileged role, and verify the old owner credential fails authentication. Do not rotate `kernscan_app`'s credential.
6. **Cutover gate before `0006`/`0007`:** active production deployment is the tenant-aware build; runtime has no owner credential; old deployments are disabled; old owner credential authentication fails; `pg_stat_activity` shows no runtime/old-deployment sessions for owner, superuser, `BYPASSRLS`, or table-owning roles; `verify-rls.mjs --pre` passes; `kernscan_app` has no tenant DML; tenant endpoints are fail-closed `503`; fresh backup exists; staging rehearsal passed. If any gate fails, do not run `0006` or `0007`; keep the app fail-closed `503` and fix the gate.

### Phase 3 — Enforce ownership constraints, then RLS

1. Apply `0006_findings_ownership_enforce.sql` with the operator owner credential. The transaction must copy/reconcile/delete remaining null-owner rows, assert zero null owners, install final `not null` and composite constraints, and leave `kernscan_app` with no tenant DML and RLS disabled. The tenant-aware application remains fail-closed `503`.
2. Apply `0007_rls_enforce.sql` with the operator owner credential. In one transaction it grants exactly the per-table privileges in C.9.2, revokes archive/`schema_migrations`/`TRUNCATE`/`REFERENCES`/`TRIGGER` access, enables and forces RLS with policies, and asserts role flags, no ownership, and no membership paths. The application remains `503` until the catalog-only runtime gate confirms RLS is enabled and the runtime check passes.
3. On failure, only the failing migration's transaction rolls back: a failed `0006` leaves committed `0004` expansion/archive copies and all live rows intact; a failed `0007` leaves committed `0006` constraints and no tenant DML/RLS change. The app stays fail-closed `503`; `kernscan_app` has no tenant DML unless `0007` committed. Fix forward; never bypass RLS, disable/force-drop it, grant owner credentials to the runtime, or restore the old owner-connected build.

### Phase 4 — Verify and retire

Run `scripts/verify-rls.mjs --post` as `kernscan_app`; confirm health reports `rls: "enabled"`; verify two-account isolation, no-context zero rows, foreign `user_id` rejection, transaction-local context and pool isolation, archive denial, forced RLS, zero null owners, and all role flags. Confirm `pg_stat_activity` still contains no owner/privileged runtime sessions; any reappearance is an incident. Start the seven-day quota transition at the runtime switch and retire legacy quota counting after it. The day-90 archive purge remains a separate explicit owner-role job with one audit row per batch.

## C.3 Corrected implementation dependency graph

| Phase | Definitive deliverables | Dependencies |
|---|---|---|
| **P-1** | `0001_init.sql`, `0002_findings.sql` (including `scans.scoring_version`, `scans.coverage`, `scans.complete`), migration ledger/preflight/checksum. | None. |
| **P-2** | Scoring catalogue/coverage (Section 1); consumes `scans.scoring_version` from `0002`. | P-1. |
| **P-3** | TLS trust-chain, hostname validation, pinned-DNS safe fetch (Section 2). | None. |
| **P-4** | CWE mapping (Section 8). | None. |
| **P-5** | API surface, error envelope, docs consistency (Section 9). | None. |
| **P-6** | Authors `0003_ownership.sql`, `0004_findings_ownership_expand.sql`, `0005_app_role_provision.sql`, `0006_findings_ownership_enforce.sql`, `0007_rls_enforce.sql`; tenant DB helper, owner-scoped repository, fail-closed role/RLS check, `verify-rls` pre/post modes. Does not apply `0006` or `0007` during phase deployment. | P-1. |
| **P-7** | Lifecycle state machine using `finding_events` from `0004`. | P-6. |
| **P-8** | Ownership flows using `0003_ownership.sql` tables; no separate migration number. | P-1, P-6. |
| **P-9** | Full-scan authorization gate, preview-cache guard, quota transition (Section 4). | P-5, P-6, P-8. |
| **P-10** | Scanner accuracy and Node/Python parity (Section 10); consumes the catalogue from P-2. | P-2. |
| **Cutover** | Applies `0001`–`0005`, executes Phase 2 runtime switch and privileged-session elimination gate, applies `0006`, applies `0007`, verifies, runs day-7/day-90 tasks. | P-1 through P-10 merged and staging-rehearsed. |

Definitive edges: `P-1 → P-2`, `P-1 → P-6`, `P-2 → P-10`, `P-6 → P-7`, `P-6 → P-8`, `P-5 + P-6 + P-8 → P-9`, and `P-1…P-10 → Cutover`. P-3, P-4, and P-5 have no dependencies and may start immediately. P-2 starts after P-1; P-10 starts only after P-2 is complete and must not run in parallel with P-2. P-7, P-8, and P-9 follow P-6; P-10 may run in parallel with P-7, P-8, and P-9 once P-2 is complete. No phase applies `0006` or `0007`, enables live-table RLS, or grants tenant DML to `kernscan_app` before the Cutover phase.

## C.4 Deployment prerequisites and verification checklist

**Prerequisites (hard gates).**

- Owner/migration credential exists only in the operator migration job/secret store; after Phase 2 rotation, only the new credential is used there. It is never in runtime env, source, fixtures, or logs.
- `kernscan_app` is created by `0005` as `NOLOGIN`, `NOINHERIT`, with no table/sequence/function privileges, no archive access, no ownership, no direct or indirect role membership, no superuser/`BYPASSRLS`/`createdb`/`createrole`; its password is set by the operator from the secret store outside migrations. `0005` grants only database `CONNECT` and schema `USAGE` and revokes `CREATE`/`TEMPORARY` database and `CREATE` schema rights from `PUBLIC` and `kernscan_app`.
- `DATABASE_URL_APP` is configured for runtime and the owner `DATABASE_URL` is absent from every runtime scope. Operator confirms the hosting platform can retire old deployments and observe that none are serving.
- Operator confirms the database owner role can rotate its password and terminate other privileged sessions. If not, the cutover is blocked.
- Fresh backups exist before `0004` and again before `0006`; restore path is confirmed.
- Staging rehearsal of `0001`–`0007`, failed `0006`/`0007`, owner-session termination, and tenant-aware fail-closed behavior is complete.

**Migration dependencies.** `0001`–`0004` are additive and may be applied during Phase 1 while the old owner app runs. `0005` is role provisioning only and grants no tenant DML. `0006` and `0007` are applied only after the Phase 2 cutover gate; `0007` is the only migration that couples tenant DML grants and forced RLS. Do not apply `0007` without `0006`; do not apply either earlier.

**Verification checklist.**

- [ ] Before `0006`: `verify-rls.mjs --pre` proves `kernscan_app` connection, false privilege flags, no object ownership, no direct/indirect membership and no role-assumption path (version-branched check: `MEMBER` on PostgreSQL 15, `SET` on PostgreSQL 16+), no executable privileged/`SECURITY DEFINER` function, no default-ACL grants, no table/sequence/function privileges (including through `PUBLIC`), and archive denial. Exact pre-cutover expectations are in C.9.5; any deviation fails.
- [ ] Before `0006`: the C.9.5 catalog checks prove effective, direct, inherited-membership, and PUBLIC ACL privileges are false for every application, tenant, ownership, and archive table. PUBLIC grants are inspected with `aclexplode(coalesce(relacl, acldefault('r', relowner)))` where `grantee = 0`; passing the pseudo-role name `public` as a role argument to `has_*_privilege` is not a valid check and must not be used. `0005` grants only `CONNECT` and schema `USAGE`. The verifier's minimum supported server version is PostgreSQL 15 (C.9.8): it reads `current_setting('server_version_num')::int` and aborts below `150000`, runs the recursive `pg_auth_members` closure on both supported versions, and selects the role-assumption capability check by version (`MEMBER` on PostgreSQL 15, `SET` on PostgreSQL 16+; the `SET` form is never executed on PostgreSQL 15). Every allowlist-dependent query is a self-contained statement-scoped `function_allowlist` CTE with no `create temp table`, so it returns the same result under autocommit and inside a transaction.
- [ ] Before `0006`: health reports `kernscan_app` and RLS disabled/pending using catalog-only queries and performs no application-table read, insert, delete, or DDL; every gated route returns its exact C.2/C.9.2 `503` code (`AUTH_UNAVAILABLE`, `TENANT_UNAVAILABLE`, or `DB_UNAVAILABLE`) before SQL; no route returns `500`, `42501`, or false success; there is no owner fallback.
- [ ] Before `0006`: old deployments are disabled; old owner credential authentication fails; `pg_stat_activity` shows no runtime/old-deployment sessions for owner, superuser, `BYPASSRLS`, or table-owning roles.
- [ ] After `0006`, before `0007`: zero null owners; final `not null`, unique `(user_id, asset, rule, fingerprint)`, and composite constraints present; all C.9.4 required assertions were registered (`pre_copy` 3, `pre_delete` 28, `post_delete` 9) and each recorded `passed = true`; the `pre_copy`, `pre_delete`, and `post_delete` gates passed with zero missing, failed, duplicate, or unregistered results (candidate/missing/duplicate/conflicting/`EXCEPT ALL` equality in both directions, relationship keys, archive parents, zero-event expectation, `no_dependent_fk`, post-delete null-owner zero, anti-cascade, exact delete counts, `delete_log_subset`); a rehearsal that forces one `post_delete` assertion false leaves all live rows and no constraint (whole `0006` rolled back); `kernscan_app` still has no table DML; app remains `503`. A failed `0006` leaves committed `0004` expansion/archives intact.
- [ ] After `0007`: `verify-rls.mjs --post` proves forced RLS, no-context zero rows, foreign `user_id` rejection, transaction-local context, pool isolation, cross-user denial, archive/`schema_migrations` denial, exact C.9.2 grants, false `TRUNCATE`/`REFERENCES`/`TRIGGER`, zero null owners, and no membership/ownership/privileged-function path, with the role-assumption capability check run in its version-appropriate form (PostgreSQL 15 `MEMBER`, PostgreSQL 16+ `SET`). Exact post-cutover expectations are in C.9.5; any extra privilege fails.
- [ ] After `0007`: authentication (`users` lookup/create/update), session creation (`sessions` insert), session read, and logout (`sessions` delete) succeed under `kernscan_app`; negative tests prove no table outside the C.9.2 matrix is accessible.
- [ ] After `0007`: health reports `rls: "enabled"`; two-account smoke test passes; `pg_stat_activity` shows no owner/privileged runtime sessions.
- [ ] Any failed gate leaves the runtime fail-closed `503`; never disable RLS, grant owner runtime access, or restore the old owner-connected build to clear it.

## C.5 Corrected rollback strategy

Database rollback remains forward-only. Never drop `user_id`, composite constraints, RLS policies, `kernscan_app`, or archive tables; never run a down migration. Application rollback is allowed only to a previous **tenant-aware** build that uses `DATABASE_URL_APP`/`kernscan_app`; no owner-connected build is ever rollback-eligible.

| Stage | Allowed rollback | Forbidden |
|---|---|---|
| Phase 1 (`0001`–`0005`, old app still running) | Keep old owner app running during additive expansion; fix forward. | Dropping columns/archives/role; applying `0006`/`0007` before switch. |
| Failed `0004` transaction | Its own transaction rolls back; fix forward and retry. | Treating `0004` and `0006` as one transaction; deleting live rows to clear a failure. |
| Phase 2 after runtime switch/owner credential invalidation, before `0006` | Redeploy only the tenant-aware build on `kernscan_app`, or leave fail-closed `503`. | Restoring the pre-cutover owner-connected build; reissuing owner credential to runtime. |
| Failed `0006` transaction | Only `0006` rolls back; committed `0004` expansion and archive copies remain, live rows unchanged; fix forward and retry. | Deleting archive rows or live rows to clear a failure; dropping ownership constraints; disabling RLS. |
| After `0006`, before `0007` | Keep constraints; fix forward and apply `0007`, or remain fail-closed `503`. | Re-granting owner runtime; dropping constraints; disabling RLS. |
| After `0007` | Keep schema, role, grants, policies, archives; redeploy only tenant-aware build on `kernscan_app`; if none is safe, remain `503`. | Disabling/force-dropping RLS, dropping ownership columns, granting archive access, restoring owner runtime. |
| Catastrophic backup restore | Restore into an isolated controlled database, rotate credentials, keep runtime fail-closed, reapply `0001`–`0007` forward, and repeat the full Phase 2 gate including `pg_stat_activity` verification. | Serving traffic from restored data through the old owner-connected application or any privileged runtime role. |

## C.6 Superseded instructions and document reconciliation

The following instructions are historical and are replaced by Appendix C. They remain in the document for audit; §A.7 items 17–42 record them.

- Appendix B.1's six-file sequence and `0005_app_role_grants.sql`: replaced by C.1's seven files. In particular, `0005` no longer grants tenant DML, and the combined `0006` is split between `0006_findings_ownership_enforce.sql` and `0007_rls_enforce.sql`.
- Appendix B.2's Phase 2 deployment/rotation steps: replaced by C.2, which adds pre-deployment credential verification, explicit old-deployment retirement, owner credential rotation for the migration operator only, mandatory privileged-session termination, and `pg_stat_activity` gate evidence.
- Appendix B.3's phase table and dependency paragraph: replaced by C.3; P-10 remains strictly after P-2, and Cutover applies `0006` and `0007`.
- Appendix B.4's prerequisites, verification, and rollback: replaced by C.4 and C.5.
- The Database migration plan and Safe application and database rollback strategy's old "redeploy previous build" wording: replaced by C.5; only a previous tenant-aware build using `DATABASE_URL_APP`/`kernscan_app` is rollback-eligible, and the old owner-connected build is prohibited.
- Appendix B.5's claim that no active contradiction remains: replaced by this revision; B.5 is itself historical.
- §A.3's parallel-execution paragraph, §A.4's sequence and rollback paragraph, §A.5's ordering and rollback readiness, and §A.6's implementation-ready verdict: superseded by C.2, C.3, C.4, C.5, and C.7.
- §12 item 10's "scanner parity is independent and can run in parallel with 2–9": corrected in place and registered in §A.7 item 17; P-10 depends on P-2.
- §6.4 and the consolidated affected-file inventory's `0004_rls.sql`/six-file references: corrected to the seven C.1 filenames and registered in §A.7 item 18.
- Ad hoc migration names in §3.4 and §5.4: historical; replaced by C.1 filenames and registered again in §A.7 item 19.
- **Item 28 — schema naming:** the `0006` key `(user_id, asset_key, rule_key, fingerprint)` in the earlier C.1 text is erroneous. The baseline columns are `asset` and `rule` (`api/_lib/schema.js:59-64`; `api/_lib/findings.js:161-166`). The definitive key is `(user_id, asset, rule, fingerprint)`; `fingerprint` is the only new field. No `asset_key`/`rule_key` rename is authorized.
- **Item 29 — pre-RLS permissions and availability:** earlier statements that `kernscan_app` has "no tenant DML" without defining authentication, health, or operational behavior are superseded. `0005` grants only database `CONNECT` and schema `USAGE`, revokes `CREATE` and all table/sequence/function/default-ACL privileges from `PUBLIC` and `kernscan_app`, and grants no exceptions. From `0005` until `0007` commits, all application-table access is absent and the exact `503` contract in C.2/C.9.2 applies; health is catalog-only.
- **Item 30 — `0007` least privilege:** the earlier blanket grant of `select/insert/update/delete` on tenant tables and `select` on reference tables is superseded by the table-by-table matrix in C.9.2. Authentication/session operations become available only after `0007`; archives, `schema_migrations`, `TRUNCATE`, `REFERENCES`, and `TRIGGER` are never granted.
- **Item 31 — RLS threat model:** any implication that the transaction-local `app.user_id` GUC is an unforgeable identity boundary is superseded. It is server-derived query-routing context, not authentication. RLS does not protect against arbitrary SQL/SQL injection under `kernscan_app`, compromised privileged credentials, owner/`BYPASSRLS` connections, or unsafe `SECURITY DEFINER` functions; C.7 and C.9.3 state the exact protections and limitations.
- **Item 32 — archive ordering:** earlier archive descriptions that copy "findings, their verifications, and scans" without a dependency order or reconciliation assertions are superseded by C.9.4. Actual FKs are `findings.scan_id → scans(id) ON DELETE CASCADE` and `finding_verifications.finding_id → findings(id)`/`.scan_id → scans(id)` both `ON DELETE CASCADE`; copy order is `scans → findings → finding_verifications → finding_events`, deletion is child-first only after archive verification and an anti-cascade assertion, and original IDs/`scan_id`/`finding_id` are preserved.
- **Item 33 — membership verification:** earlier `verify-rls.mjs` checks limited to the role's own flags and object ownership are superseded by C.9.5, which requires direct and indirect membership paths, `SET ROLE`, inherited privileges, superuser/`BYPASSRLS`/`CREATEROLE`/`CREATEDB` flags, object ownership, privileged-function access, and database/schema/default-ACL checks in both `--pre` and `--post` modes.
- **Item 34 — `0004` column order:** earlier `0004` text that copied rows with `user_id is null` before adding `user_id` is superseded. Nullable `user_id` and `fingerprint` are added first; archive tables carry nullable `user_id` and (`findings_legacy_archive` only) nullable `fingerprint`; baseline rows are archived as null-owner records with original IDs and relationships; copy verification precedes commit (C.1, C.9.4).
- **Item 35 — separate transactions:** earlier wording that an exception rolls back the entire `0004`/`0006` operation is superseded. `0004` and `0006` are independent atomic migrations; a failed `0006` leaves committed `0004` expansion/archive copies and live rows intact, and deletes nothing before all checks in its transaction pass (C.1, C.2, C.5, C.9.4).
- **Item 36 — PUBLIC privilege checks:** every earlier table/schema/database/function privilege check that passed the pseudo-role name `public` as a role argument is superseded by C.9.5 ACL inspection using `aclexplode` with grantee OID `0`, separate from effective, direct, and inherited-membership checks.
- **Item 37 — function privilege allowlist:** earlier references to an "exact conditional EXECUTE grant" alongside an expectation of zero executable non-built-in functions are superseded by the explicit allowlist in C.9.5; empty by default and permitting only an exact, approved, non-`SECURITY DEFINER` extension function if proven necessary, with no PUBLIC grant.
- **Item 38 — complete archive verification:** earlier "repeat for each table" archive instructions are superseded by the explicit per-table checks in C.9.4 for all four archive tables.
- **Item 39 — PostgreSQL version:** the verifier's catalog queries and privilege types require PostgreSQL 15 or newer; unsupported privilege types (for example `MAINTAIN`) are not assumed. See C.9.8.
- **Item 40 — role-capability compatibility (Finding 11):** the unconditional `pg_has_role('kernscan_app', r.oid, 'SET')` check in C.9.5 is superseded. `'SET'` is PostgreSQL 16+; `verify-rls.mjs` and the `0007` assertion block read `server_version_num`, abort below `150000`, run the recursive `pg_auth_members` closure on both versions, and use `'MEMBER'` on PostgreSQL 15 and `'SET'` on PostgreSQL 16+ without weakening the zero-membership posture. See C.9.5, C.9.8, C.1.
- **Item 41 — temporary function allowlist (Finding 12):** the C.9.5 `create temp table function_allowlist (...) on commit drop` and every `pg_temp.function_allowlist` reference are superseded. The allowlist is a statement-scoped inline `function_allowlist` CTE rendered from the verifier's one configured array (empty by default), so each statement works under autocommit; exact matching, extension-owned and non-`SECURITY DEFINER` checks, no `PUBLIC` `EXECUTE`, and `TEMP=false` are preserved.
- **Item 42 — archive assertion registration (Finding 13):** the C.9.4 sentence that any nonzero failure count "raises an exception" is superseded as the verification mechanism. Every required assertion is registered by name per gate (`pre_copy` 3, `pre_delete` 28, `post_delete` 9), records exactly one `passed` result, and a gate passes only with no missing, failed, duplicate, or unregistered result and the hard-coded registered count; a failed `post_delete` assertion rolls back the whole `0006` transaction. `0004` and `0006` remain independent transactions. See C.9.4.

## C.7 Readiness verdict and remaining risks

**The design correction is complete, but production cutover is not ready to execute and implementation is not authorized.** The prior §A.6 "implementation-ready" verdict is superseded. P-1 remains the first unit and requires explicit authorization; no migration, environment change, database role, or deployment may begin under this appendix.

### C.7.1 RLS threat model and trust boundaries

**Assets:** tenant findings, verifications, events, scans, ownership challenges/grants, user credentials, sessions, operational records, and legacy archives. **Trust boundary:** the serverless runtime holds `DATABASE_URL_APP` for `kernscan_app`; the operator holds the separate owner/migration credential outside runtime scope. HTTP identity is derived only from the verified server session; the client never supplies `app.user_id`.

**What tenant RLS protects against (application query mistakes).** With forced RLS and server-derived transaction-local `app.user_id` (plus `app.principal_id` for verified-email no-account ownership rows):

- a tenant query that omits `where user_id = ...` returns no rows or fails `WITH CHECK` instead of reading/writing another tenant;
- unscoped legacy queries and list queries cannot cross tenants;
- a pooled connection that leaks a prior request's context is prevented when context is set with `set_config(..., true)` inside each transaction and cleared before return; verification must test pool reuse;
- access by another tenant's object ID is denied when the ID comes from a request and context comes from the authenticated session;
- inserts/updates with a mismatched `user_id` are rejected by policy `with check`.

**What RLS does not protect against (arbitrary SQL or privileged credentials).**

- `app.user_id` is query-routing context, **not authentication** and not an unforgeable identity boundary. Any code able to execute arbitrary SQL as `kernscan_app` can call `set_config('app.user_id', '<another-user-uuid>', true)` and then read that user's rows within the policy. SQL injection or an unsafe dynamic query under the application role therefore defeats tenant isolation. A negative test must demonstrate this limitation and record it as expected, not as a passing isolation proof.
- RLS does not protect against a compromised runtime holding `DATABASE_URL_APP`; that credential can execute the same arbitrary SQL.
- RLS does not protect queries made through an owner, superuser, `BYPASSRLS`, or table-owning connection; such credentials must be absent from runtime, rotated, and session-terminated before enforcement.
- RLS does not protect against an over-broad `SECURITY DEFINER` function or a role-membership/inheritance path to a privileged role.

**Required controls (not substitutes for RLS).** State-derived identity only; parameterized SQL; no string-built or dynamic SQL in tenant paths; transaction-local context set per request/transaction and never from request input; no unnecessary `SECURITY DEFINER` functions (none are permitted in Phase 0 application paths); no role memberships or ownership for `kernscan_app`; no runtime owner/`BYPASSRLS` credential. Stronger database-verified identity (per-user database roles or database-verified tokens) requires a different architecture and is outside Phase 0 scope.

**Three distinct guarantees.** (1) *Schema-query-mistake isolation*: provided by forced RLS under the application role. (2) *Arbitrary-SQL isolation*: **not provided**; arbitrary SQL under the application role can forge the GUC. (3) *Privileged-credential protection*: **not provided by RLS**; provided only by removing, rotating, and terminating privileged credentials and verifying no membership path exists.

### C.7.2 Remaining risks and unresolved operational gates

1. **Hosting retirement evidence.** If Vercel cannot disable/retire old deployments and demonstrate zero old-deployment traffic, cutover is blocked. Credential rotation plus session termination still prevents old owner access, but the platform gate must be recorded.
2. **Owner-role session control.** If the migration/owner role cannot rotate its password and terminate all other privileged sessions, cutover is blocked. Existing sessions survive password changes; do not proceed on the assumption that rotation alone disconnects them.
3. **Pre-RLS `kernscan_app` credential window.** The runtime credential exists before `0007`, but `0005` grants only `CONNECT`/schema `USAGE`, no table DML, and the tenant-aware app returns exact `503` responses until RLS is enabled. The credential must still be treated as a production secret; any accidental table/sequence/function grant, membership path, or `42501`/`500` route response before `0007` is a release blocker.
4. **Intentional availability gap.** Authentication, tenant, ownership, quota, leads, vitals, metrics, jobs, admin, checkout, and webhook operations are unavailable (`503`) from the Phase 2 switch until `0007` commits and the catalog-only runtime gate confirms RLS. Health remains available with catalog-only liveness. This is required fail-closed behavior, not a regression.
5. **Archive procedure failure.** If any copy, reconciliation, orphan, relationship, duplicate-ID conflict, or anti-cascade assertion fails, the failing migration's own transaction aborts and rolls back; a `0004` failure leaves no archive copy, and a `0006` failure leaves committed `0004` expansion/archive copies and all live rows intact. `0006` deletes nothing until every check in its transaction passes. Archive tables remain inaccessible to the application role and retained for the approved 90-day period with auditable cleanup.
6. **Mutable GUC limitation.** A code-execution or SQL-injection defect under `kernscan_app` is a tenant-isolation breach; parameterized SQL and code review reduce but cannot eliminate this. Do not describe RLS as protection against arbitrary SQL.
7. **Historical prose.** Earlier sections still contain old migration names and privileged-role assumptions; every active pointer and the §A.7 register now directs implementers to Appendix C. If another unannotated contradiction is found, Appendix C wins and the register must be extended before implementation.

**Consistency statement.** The definitive implementation plan (C.3), migration sequence (C.1), deployment order (C.2), rollback procedure (C.5), verification checklist (C.4), consolidated resolutions (C.9), and readiness verdict (C.7) now describe one architecture and one execution order: seven migrations, no application-table DML before `0007`, least-privilege DML with forced RLS in `0007`, tenant-aware runtime fail-closed on `kernscan_app` before enforcement, verified elimination of owner/privileged runtime sessions and membership paths, dependency-safe archive handling, and forward-only fail-closed rollback.


## C.8 Change log and exact sections affected

**Changes made in this revision.**

1. Replaced the six-migration sequence with the definitive seven-file sequence in C.1: role provisioning without DML, ownership constraints separate from RLS, and tenant DML granted atomically with forced RLS.
2. Replaced the cutover procedure with C.2: provision and verify `kernscan_app` before switch; run the tenant-aware build through `kernscan_app` while fail-closed; retire old deployments; rotate the owner/migration credential only; terminate all owner/privileged sessions; require `pg_stat_activity` and failed-auth evidence before `0006`/`0007`.
3. Corrected the dependency graph in C.3 and §12 item 10: P-10 depends on P-2 and must not run in parallel with it; Cutover applies `0006` and `0007`.
4. Replaced the rollback procedure with C.5: forward-only, tenant-aware-only application rollback, no owner-connected rollback, controlled restore only after the full cutover gate.
5. Updated the migration inventory in §6.4 and the consolidated affected-file inventory to the seven filenames.
6. Added the supersession register in §A.7 items 17–27 and pointers at §3.10, §6.4, the database migration plan, the rollback strategy, §A.3, §A.4, §A.5, §A.6, and the earlier readiness verdict.
7. Replaced §A.6 and the earlier final verdict with C.7's conditional readiness: design correction complete, production cutover blocked until operator gates are evidenced, implementation not authorized.

**Sections modified in this revision.**

- `§3.10` — cutover pointer updated to Appendix C.
- `§6.4` — migration filenames and pointer updated to C.1.
- `§12` item 10 — P-10 dependency corrected to require P-2.
- Database migration plan — superseded pointer updated to C.1/C.2.
- Safe application and database rollback strategy — superseded pointer and rollback bullets updated to C.5.
- `§A.3` — dependency and parallel-execution note superseded by C.3.
- `§A.4` — migration sequence note superseded by C.1/C.2.
- `§A.5` — deployment ordering/prerequisite note superseded by C.2/C.4/C.5.
- `§A.6` and the earlier final implementation-readiness verdict — superseded by C.7.
- `§A.7` — added items 17–27 registering all Appendix B and earlier superseded migration, cutover, dependency, rollback, and readiness instructions.
- Consolidated affected-file inventory — seven migration filenames.
- Appendix C — new definitive revision appendix (C.0–C.8).

**Superseded instructions.** Appendix B in full; the six-file migration sequence and `0005_app_role_grants.sql`/`0005_rls.sql`/`0004_rls.sql` names; the combined `0006` enforcement; reliance on alias promotion or password rotation without privileged-session termination; the P-2/P-10 parallel claim; tenant-aware-only prior rollback wording that allowed an owner-connected "previous build"; and the unconditional implementation-ready verdicts.

**Remaining risks or unresolved decisions.** None of the design decisions D1–D5 is reopened. Operational gates remain before production cutover: verified old-deployment retirement, verified owner-role session termination, staging rehearsal, backups, and a fail-closed `503` window until `0007` commits. If any of those cannot be evidenced, the cutover is blocked rather than weakened.

### Revision 2026-12-31 (second revision): five review findings resolved

The following changes supersede only the conflicting statements listed in §A.7 items 28–33; all seven migrations, fail-closed cutover, privileged-session termination, dependency graph, and forward-only rollback remain unchanged.

1. **§C.1, §C.9.1** — corrected the `0006` key from `(user_id, asset_key, rule_key, fingerprint)` to `(user_id, asset, rule, fingerprint)`; documented `fingerprint` as new and the invented rename as erroneous.
2. **§C.1, §C.2, §C.4, §C.9.2** — defined `0005` least privilege (only database `CONNECT` and schema `USAGE`), exact pre-`0007` behavior for every route category, the 503 codes, catalog-only health, the table-by-table `0007` privilege matrix, and forced-RLS policies for both authenticated `user_id` and no-account `principal_id` ownership rows.
3. **§C.7, §C.9.3** — added the RLS threat model: mutable `app.user_id` is routing context, not authentication; RLS does not stop arbitrary SQL under `kernscan_app`, compromised credentials, privileged connections, or unsafe `SECURITY DEFINER` functions; added the expected-limitation bypass test.
4. **§C.1, §C.6, §A.7 item 32, §C.9.4** — specified the FK-derived archive copy/verification/delete procedure, reconciliation queries, preservation of IDs and `scan_id`, duplicate-ID handling, and abort conditions.
5. **§C.2, §C.4, §C.9.5** — extended `verify-rls.mjs --pre`/`--post` to direct/indirect membership paths, `SET ROLE`, inherited privileges, privileged flags, ownership, privileged-function access, default ACLs, and exact expected pre/post results.
6. **§C.6, §A.7 items 28–33, §C.7, §C.8, §C.9** — registered every supersession and added the consolidated resolution register with traceable verification.

**Sections modified in this revision.** Appendix C §C.1, §C.2, §C.4, §C.6, §C.7, §C.8, new §C.9; §A.7 items 28–33.

**No implementation or deployment occurred.** Only this Markdown design document was modified. No application source, migration file, environment variable, database state, deployment, test, build, lint, migration, or scan was changed or executed. Only read-only file inspection commands were used; no database or runtime verification was run, so every check in C.4/C.9 is a required future gate, not a claimed result.

### Revision 2026-12-31 (third revision): findings 6–10 resolved

The following changes supersede only the conflicting statements listed in §A.7 items 34–39; Appendix C remains the authoritative seven-migration architecture, with the same fail-closed cutover, privileged-session termination, and forward-only rollback.

1. **Finding 6 — `0004` column order.** C.1, C.9.1, and C.9.4 now add nullable `user_id`/`fingerprint` before any `user_id is null` predicate; archive tables carry nullable `user_id` (all four) and nullable `fingerprint` (`findings_legacy_archive`); baseline rows are null-owner legacy records with original IDs and relationships; copy verification is explicit.
2. **Finding 7 — transaction boundaries.** C.1, C.2, C.5, and C.9.4 now state that `0004` and `0006` are independently atomic; a failed `0006` leaves committed `0004` expansion/archive copies and live rows intact; no deletion occurs before all `0006` checks pass.
3. **Finding 8 — PUBLIC ACL checks.** C.4, C.9.2, and C.9.5 replace every privilege check that passed the pseudo-role name `public` as a role argument with `aclexplode` and grantee OID `0`, separating effective, direct, inherited-membership, and PUBLIC privileges.
4. **Finding 9 — function allowlist.** C.9.2 and C.9.5 define the explicit allowlist, empty by default, exact-signature and extension-owned, non-`SECURITY DEFINER`, with no PUBLIC grant; unexpected function privileges fail while approved entries do not.
5. **Finding 10 — complete archive verification.** C.9.4 specifies executable checks for all four archive tables: candidate counts, missing IDs, duplicate-ID conflicts, both-direction `EXCEPT ALL` equality, `scan_id`/`finding_id` preservation, archive parents, null-owner rows, anti-cascade, and exact delete counts.
6. **PostgreSQL compatibility.** C.9.8 sets the verifier minimum to PostgreSQL 15, names the catalog APIs used, and excludes unsupported privilege types such as `MAINTAIN`.

**Sections modified in this revision.** Appendix C §C.1, §C.2, §C.4, §C.5, §C.6, §C.7, §C.8, §C.9.1, §C.9.2, §C.9.4, §C.9.5, §C.9.6, new §C.9.7 and §C.9.8; §A.7 items 34–39.

**No implementation, deployment, or runtime verification occurred.** Only `PHASE_0_REMEDIATION_DESIGN.md` was modified; no application source, migration file, environment, database state, deployment, test, build, lint, migration, or scan was created or executed. P-1 remains unauthorized.

### Revision 2027-01-01 (fourth revision): findings 11–13 resolved

The following changes supersede only the conflicting statements listed in §A.7 items 40–42; Appendix C remains the authoritative seven-migration architecture, with the same fail-closed cutover, privileged-session termination, dependency graph, and forward-only rollback.

1. **Finding 11 — PostgreSQL 15 compatibility.** C.9.5, C.9.8, and C.1 (`0007`) now read `server_version_num`, abort below `150000`, run the recursive `pg_auth_members` closure on every supported version, and branch the role-assumption capability check (`MEMBER` on PostgreSQL 15, `SET` on PostgreSQL 16+; the `SET` form is never executed on PostgreSQL 15). The zero-membership posture is unchanged on both versions.
2. **Finding 12 — temporary function allowlist.** C.9.5 removes the `on commit drop` temp table and every `pg_temp.function_allowlist` reference, replacing them with a statement-scoped inline `function_allowlist` CTE rendered from the verifier's single configured array (empty by default); exact matching, extension ownership, non-`SECURITY DEFINER`, no `PUBLIC` `EXECUTE`, and `TEMP=false` are preserved, and every statement is correct under autocommit.
3. **Finding 13 — fail-closed archive assertions.** C.9.4 adds `archive_required_assertions` and `archive_assertion_results`, a named registry with hard-coded gate counts (`pre_copy` 3, `pre_delete` 28, `post_delete` 9), explicit result recording, and gate checks that fail on any missing, failed, duplicate, or unregistered result. The `pre_copy`/`pre_delete`/`post_delete` boundaries and the independent atomicity of `0004` and `0006` are preserved; a failed `post_delete` assertion rolls back every delete in `0006`.
4. **Dependent sections.** C.1, C.4, C.6, C.9.6, and C.9.7 are updated to match, and §A.7 items 40–42 register the supersessions.
5. **Open decisions recorded, not invented.** The `finding_events` archive column list remains the C.7.2 open item and is the list the `events` assertions compare; the function allowlist is empty and no extension entry is asserted as legitimate until design review registers one.

**Sections modified in this revision.** Appendix C §C.1, §C.4, §C.6, §C.8, §C.9 (introduction, §C.9.4, §C.9.5, §C.9.6, §C.9.7, §C.9.8); §A.7 items 40–42.

**No implementation, deployment, or runtime verification occurred.** Only `PHASE_0_REMEDIATION_DESIGN.md` was modified; no application source, migration file, environment, database state, deployment, test, build, lint, migration, or scan was created or executed. P-1 remains unauthorized.


## C.9 Consolidated resolution register (2026-12-31; extended 2027-01-01)

This register resolves the thirteen review findings (1–5 here and 6–13 in C.9.4/C.9.5/C.9.7) without implementation. It is normative where it conflicts with earlier text; §A.7 items 28–42 register the supersessions. All checks below are required future gates, not claimed results.

### C.9.1 Finding 1 — schema naming and the corrected composite key

**Confirmed baseline.** `findings` defines `rule text not null`, `asset text not null`, and `scan_id uuid not null references scans(id) on delete cascade` (`api/_lib/schema.js:59-64`). Existing deduplication filters `where asset = $1 and rule = $2` (`api/_lib/findings.js:161-166`). The baseline has no `asset_key` or `rule_key` columns, and no `fingerprint` column.

**Resolution.** The `0006` uniqueness constraint is exactly:

```sql
unique (user_id, asset, rule, fingerprint)
```

- `asset` and `rule` keep their baseline names; no rename is authorized.
- `fingerprint` is the **new** field. `0004` adds nullable `user_id` to the legacy tables and nullable `fingerprint` to `findings` **before** evaluating any `user_id is null` predicate; `0006` backfills retained rows with the Section 3.3 algorithm, asserts no null value, then sets `not null`. Legacy rows moved to archive retain their original columns; archive tables carry nullable `user_id` and (`findings_legacy_archive` only) nullable `fingerprint` as legacy evidence, and baseline rows archive with those values `NULL`.
- The earlier `asset_key`/`rule_key` spelling was an erroneous proposed rename (item 28). All migration descriptions, indexes, constraints, verification queries, and examples use `(user_id, asset, rule, fingerprint)`.

**Traceable verification.**

```sql
-- Expected: zero rows.
select table_name, column_name
from information_schema.columns
where table_schema = 'public'
  and table_name = 'findings'
  and column_name in ('asset_key', 'rule_key');

-- Expected: one unique index whose key columns are exactly
-- user_id, asset, rule, fingerprint in that order.
select i.relname, pg_get_indexdef(i.oid)
from pg_index x
join pg_class i on i.oid = x.indexrelid
join pg_class t on t.oid = x.indrelid
where t.relname = 'findings' and x.indisunique;
```

### C.9.2 Finding 2 — pre-RLS permissions, availability, and the 0007 privilege matrix

**`0005` grant/revoke set (exact).**

- Create `kernscan_app` as `NOLOGIN`, `NOINHERIT`, non-owner, non-superuser, no `createdb`/`createrole`/`bypassrls`, owning nothing, with no role memberships.
- Grant only: `CONNECT` on the current database and `USAGE` on schema `public`.
- Revoke from both `PUBLIC` and `kernscan_app`: `CREATE` and `TEMPORARY` on the database; `CREATE` on schema `public`; all privileges on all tables (application, tenant, ownership, operational, archives, `schema_migrations`), all sequences, and all non-built-in functions; all default ACLs for future objects. Grant no default privileges.
- Grant no exceptions for `users`, `sessions`, `rate_limits`, health support tables, or any operational table. `0005` creates no RLS policies and grants no DML.

**Pre-`0007` behavior (from `0005` until `0007` commits).** `kernscan_app` has no application-table privileges. Behavior is decided before `ensureStoreSchema()`, `ensureAuthSchema()`, rate limiting, idempotency, metrics, or any SQL:

| Route/category | Pre-`0007` response | Required proof |
|---|---|---|
| `GET /api/health` | `200` liveness with `rls: "disabled"`/`"pending"`; catalog/session queries only; no application-table read, insert, update, delete, or DDL | Test under `kernscan_app` with zero table grants; assert query text uses only `pg_catalog`, `current_user`, `pg_roles`, `pg_class`, `pg_namespace`, `has_table_privilege` |
| Static assets / SPA | Remain available; no DB access | Route inventory confirms no DB import/access |
| Database-independent preview | Only if P-1 explicitly classifies it and a test proves zero DB calls; otherwise gated | No current route is assumed DB-independent; any DB call returns the applicable `503` below before SQL |
| Auth/session/verification (`/api/auth`, session create/read/logout, `/api/verify`) | `503 AUTH_UNAVAILABLE` | Response code/body exact; no session row inserted/deleted; no false success |
| Tenant data (`/api/findings`, authenticated scan persistence/read, tenant report retrieval) | `503 TENANT_UNAVAILABLE` | No query executed; no `42501` or `500` |
| Ownership, quota, leads, vitals, metrics, jobs, admin, checkout, webhook (`/api/ownership`, `/api/quota`, `/api/scan` lead/report persistence, `/api/vitals`, `/api/admin`, `/api/checkout`, `/api/razorpay-webhook`, `/api/jobs`) | `503 DB_UNAVAILABLE` | No query executed; no `42501` or `500`; no claimed state change |

The unified error envelope is `{ error, code }` with the exact code shown. `503` responses include `Retry-After` and are not cached as success. No route may swallow a permission error and report success.

**`0007` least-privilege matrix (definitive).**

| Object | Required application operation | Post-`0007` privilege | Forced RLS | Why / limit |
|---|---|---|---|---|
| `findings` | List/detail, state transition, scan upsert | `SELECT, INSERT, UPDATE` | Yes | Tenant rows only; no `DELETE` (archive/owner cleanup only); `WITH CHECK` prevents foreign `user_id` |
| `finding_verifications` | Append verification history, read detail | `SELECT, INSERT` | Yes | Evidence is append-only; no update/delete |
| `finding_events` | Append lifecycle audit event, read timeline | `SELECT, INSERT` | Yes | Immutable audit; no update/delete |
| `scans` | Save and read own scan | `SELECT, INSERT` | Yes | Scans are immutable; no update/delete |
| `ownership_challenges` | Create, read, consume token | `SELECT, INSERT, UPDATE` | Yes | `consumed_at` is an update; no delete |
| `domain_grants` | Create, read, revoke, record DNS recheck | `SELECT, INSERT, UPDATE` | Yes | `revoked_at`/`last_dns_check_at` are updates; no delete |
| `users` | Signup/lookup, login lookup, profile/password update | `SELECT, INSERT, UPDATE` | No | Cross-user lookup is required before identity exists; no delete |
| `sessions` | Create, read current session, logout/expiry delete | `SELECT, INSERT, DELETE` | No | Lookup precedes tenant context; `DELETE` is required for logout; no update |
| `rate_limits` | Atomic quota/rate counter read and upsert | `SELECT, INSERT, UPDATE` | No | Shared keys are not tenant rows; no delete |
| `leads` | Create lead/report request, admin list | `SELECT, INSERT` | No | No update/delete in application paths |
| `subscribers` | Subscribe/plan lookup, checkout update, admin list | `SELECT, INSERT, UPDATE` | No | No delete |
| `vitals` | Record vitals, admin read | `SELECT, INSERT` | No | No update/delete |
| `api_metrics` | Record latency, health summary, retention prune | `SELECT, INSERT, DELETE` | No | `DELETE` only for documented retention cleanup |
| `jobs` | Enqueue, claim, update status/error, retention prune | `SELECT, INSERT, UPDATE, DELETE` | No | Worker lifecycle requires all four |
| `idempotency_keys` | Reserve key, read result, expire/prune | `SELECT, INSERT, DELETE` | No | No update |
| `schema_migrations` | None for runtime | None | n/a | Migration/owner credential only |
| All `*_legacy_archive` tables | None for runtime | None | Yes (no policies) | Archive retained for operator/90-day cleanup; application role denied |
| Sequences | Only if `pg_get_serial_sequence` proves a required sequence exists | Conditional `USAGE, SELECT` on that exact sequence only | n/a | Baseline uses `gen_random_uuid()` and defines no application sequence; grant none if none exist |
| Non-built-in functions | None by default; only functions on the explicit C.9.5 allowlist if an actual schema/runtime requirement is proven | None by default; exact `EXECUTE` only for an allowlisted, extension-owned, non-`SECURITY DEFINER` function | n/a | Built-in `pg_catalog` functions remain available; PUBLIC never receives `EXECUTE`; no `SECURITY DEFINER` functions in application paths |

`0007` revokes `TRUNCATE`, `REFERENCES`, and `TRIGGER` from `PUBLIC` and `kernscan_app` on every table, and grants no archive or `schema_migrations` privilege. Tenant tables (`findings`, `finding_verifications`, `finding_events`, `scans`) use `using (user_id = nullif(current_setting('app.user_id', true), '')::uuid)` plus `with check`. Ownership tables use the Section 5/D2 principal model: `using` and `with check` match `(user_id = nullif(current_setting('app.user_id', true), '')::uuid)` for accounts, or `(user_id is null and principal_id = nullif(current_setting('app.principal_id', true), ''))` for verified-email no-account principals. Both contexts are derived server-side (session identity or a SHA-256 hash derived from the presented one-time token), never from an arbitrary request field; no-account principals never gain tenant-table rows. `0007` asserts `relrowsecurity` and `relforcerowsecurity` are true for all six tenant/ownership tables and tests both authenticated and no-account ownership policies.

**Traceable verification.**

```sql
-- ACL decomposition. PUBLIC is grantee OID 0 in aclexplode(); never pass
-- the string 'public' to has_table_privilege() (PUBLIC is a pseudo-role).
with recursive
app_role(oid) as (
  select oid from pg_roles where rolname = 'kernscan_app'
),
membership_closure(oid) as (
  select oid from app_role
  union
  select am.roleid
  from pg_auth_members am
  join membership_closure mc on mc.oid = am.member
),
table_acl as (
  select c.oid, n.nspname, c.relname,
         a.grantee, a.privilege_type
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  cross join lateral aclexplode(
    coalesce(c.relacl, acldefault('r', c.relowner))
  ) a
  where n.nspname = 'public' and c.relkind in ('r', 'p')
),
privileges(priv) as (
  values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'),
         ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')
)
select c.relname, p.priv,
       has_table_privilege('kernscan_app', c.oid, p.priv) as effective_app_priv,
       exists (
         select 1 from table_acl a, app_role ar
         where a.oid = c.oid and a.grantee = ar.oid
           and a.privilege_type = p.priv
       ) as direct_app_priv,
       exists (
         select 1 from table_acl a
         where a.oid = c.oid and a.grantee = 0
           and a.privilege_type = p.priv
       ) as public_priv,
       exists (
         select 1 from table_acl a
         join membership_closure mc on mc.oid = a.grantee
         cross join app_role ar
         where a.oid = c.oid and a.grantee <> ar.oid
           and a.privilege_type = p.priv
       ) as inherited_membership_priv
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
cross join privileges p
where n.nspname = 'public' and c.relkind in ('r', 'p');

-- Pre-0007 expected: every effective_app_priv, direct_app_priv,
-- public_priv, and inherited_membership_priv value is false.
-- Post-0007 expected: effective_app_priv and direct_app_priv equal the
-- C.9.2 matrix exactly; public_priv and inherited_membership_priv are
-- false for every row; TRUNCATE/REFERENCES/TRIGGER are always false.
```

**Post-`0007` auth proof.** Under `kernscan_app`: insert/select/update `users` succeeds; insert/select/delete `sessions` succeeds; logout deletes only the intended session; selecting/inserting any table outside the matrix or the archives returns `42501`. Ownership tests prove an account context sees only its `user_id` rows and a no-account principal sees only its `principal_id` rows, with no cross-principal read/write. These checks are required after `0007`; they are not available during the pre-RLS outage by design.

### C.9.3 Finding 3 — RLS threat model and expected mutable-GUC limitation

The full model is in C.7.1. The three guarantees are distinct:

1. **Application query-mistake isolation.** Forced RLS plus server-derived transaction-local `app.user_id` stops omitted tenant predicates, legacy unscoped queries, pool-context leakage when context is reset per transaction, cross-user ID access when context is correctly derived, and mismatched `user_id` writes.
2. **Arbitrary SQL execution.** **Not protected.** `app.user_id` is mutable query-routing context, not an authentication token. Any caller able to run arbitrary SQL as `kernscan_app` can set another user's UUID and read that user's rows.
3. **Compromised privileged credentials.** **Not protected by RLS.** Owner/`BYPASSRLS`/superuser connections, a compromised `DATABASE_URL_APP`, or an unsafe `SECURITY DEFINER` function bypass or defeat the model. The runtime must never hold such credentials, and privilege-boundary verification must prove none is reachable.

**Required expected-limitation test.** With two users and rows in `findings`, connect as `kernscan_app`, begin a transaction, run `select set_config('app.user_id', '<user-B-uuid>', true)`, and select `findings`; the query returns user B's rows. This test **must pass as an expected limitation** and be labelled "arbitrary-SQL limitation demonstrated", never "tenant isolation passed". Separate tests prove no-context returns zero rows, user A context cannot read B by ID, and foreign `user_id` inserts fail `WITH CHECK`.

Controls remain: parameterized SQL only; no dynamic/string-built SQL in tenant paths; `app.user_id` set only from the verified server session and `app.principal_id` only from the server-computed hash of a valid no-account token inside the transaction; no `SECURITY DEFINER` functions in application paths; no role memberships; no ownership. Stronger database-verified identity (per-user DB roles or DB-verified tokens) is outside Phase 0 and would require an architecture change.

### C.9.4 Finding 4 — dependency-safe archive procedure (revised for findings 6, 7, 10, 13)

**Confirmed baseline relationships.** `findings.scan_id` is `not null references scans(id) on delete cascade` (`api/_lib/schema.js:61`). `finding_verifications` references both `findings(id)` and `scans(id)` with `on delete cascade` (`api/_lib/schema.js:98-108`). `scans` is the root parent. `finding_events` does not exist in the baseline; `0004` creates it with nullable `user_id`, so the legacy null-owner event candidate set must be empty. If any legacy event candidate exists at `0004` or `0006`, the migration aborts pending explicit review; no relationship is invented. If the actual `finding_events` columns differ from `(id, user_id, finding_id, from_state, to_state, note, actor, created_at)` used by the checks below, or if any archive source column is absent/different, the migration aborts until the schema is reconciled.

**Separate transactions and column order.** `0004` and `0006` are independent PostgreSQL migrations; they never share a transaction and the runner executes each file inside one explicit transaction (`begin` … `commit`), so every transaction-local temp table described below exists for the whole migration and no statement runs under autocommit. In `0004`, the transaction performs, in order: add nullable `user_id uuid` to `scans`, `findings`, `finding_verifications` and nullable `fingerprint text` to `findings`, and create live `finding_events` with nullable `user_id`; create the four archive tables; lock the four live tables; register the required `pre_copy` and `pre_delete` assertions; snapshot the candidate rows; evaluate and pass the `pre_copy` gate; copy the candidate rows; evaluate and pass the `pre_delete` gate; commit. No `user_id` predicate is evaluated before the column exists. In `0006`, the transaction performs, in order: lock the four live tables; register the required `pre_copy`, `pre_delete`, and `post_delete` assertions; snapshot the live `user_id is null` candidate closure; evaluate and pass the `pre_copy` gate; copy any unarchived candidate rows; evaluate and pass the `pre_delete` gate; delete children-first only after that gate has passed; evaluate and pass the `post_delete` gate; set constraints; commit. A failed `0004` rolls back only `0004`. A failed `0006` rolls back only `0006`, leaving committed `0004` expansion and archive copies and all live rows intact; no live deletion from that failed transaction remains, because every delete in `0006` precedes the `post_delete` gate and the final `commit`.

**Archive tables.** Explicit-column tables `scans_legacy_archive`, `findings_legacy_archive`, `finding_verifications_legacy_archive`, and `finding_events_legacy_archive` preserve every source column, original PK `id`, and relationship columns `scan_id`/`finding_id`. They add nullable `user_id uuid` on all four and nullable `fingerprint text` only on `findings_legacy_archive`; these are legacy evidence and baseline rows carry `NULL`. They add only `archived_at`, `archive_batch`, `archive_reason`, and `archive_source` beyond the source columns and the nullable legacy columns. Archive tables have PKs and `ON DELETE RESTRICT` FKs only among archive tables (`findings → scans`; `verifications → findings, scans`; `events → findings`), never FKs to live tables. No cascade from live to archive. Archive tables have RLS enabled with no policies and no grants to `PUBLIC` or `kernscan_app`.

**Candidate closure (transaction-local temp tables).** For both `0004` and `0006`, after the nullable columns exist, snapshot candidates into temp tables with the explicit source columns plus `user_id` and, for findings, `fingerprint`:

1. `arc_scans`: `select id, host, score, grade, totals, checks, created_at, scoring_version, coverage, complete, user_id from scans where user_id is null` (`0004` therefore treats every baseline row as a null-owner legacy record).
2. `arc_findings`: `select id, scan_id, rule, asset, location, severity, confidence, evidence, detection_method, summary, why_it_matters, remediation, cwe, cve, lifecycle_state, first_detected, last_detected, created_at, updated_at, user_id, fingerprint from findings where user_id is null`; abort if any candidate's `scan_id` is not in `arc_scans`.
3. `arc_verifications`: `select id, finding_id, scan_id, result, reason, evidence_before, evidence_after, verified_at, created_at, user_id from finding_verifications where user_id is null`; abort if any candidate's `finding_id` or `scan_id` is absent from `arc_findings`/`arc_scans`.
4. `arc_events`: `select id, user_id, finding_id, from_state, to_state, note, actor, created_at from finding_events where user_id is null`; abort if this count is not zero for the legacy baseline.

Null-owner rows that cannot be closed under this parent/child relation are migration blockers, never silently deleted or assigned to a user. Every candidate snapshot must be closed before copy. These three closure checks are the `pre_copy` assertions (`pre_copy.findings_parent_scan`, `pre_copy.verifications_parents`, `pre_copy.events_zero_candidates` in the registry below): no row is copied unless the `pre_copy` gate reports all three registered assertions passed, and the zero-event expectation at item 4 is a registered, fail-closed `pre_copy` and `pre_delete` assertion, not an informal abort note.

**Copy and deduplication.**

- Copy in dependency order: **`scans → findings → finding_verifications → finding_events`**, inserting explicit columns including original `id`, `scan_id`/`finding_id`, nullable `user_id`, and nullable `fingerprint` where applicable; never regenerate IDs. Baseline nulls are copied as SQL `NULL`.
- Deduplicate only by original PK `id` using `insert ... on conflict (id) do nothing`. Do not overwrite an existing archive row. If an archive row with the same `id` has different relationship or legacy-owner values, abort.
- A retry uses a new `archive_batch`; existing rows count as already archived once row identity matches.

**Mandatory per-table verification and required-assertion registry (Finding 13).** Every check below is a registered assertion. The migration does not rely on an informal "any failure count above zero raises": an assertion that is omitted, unregistered, duplicated, or never evaluated fails its gate.

*Assertion state.* The migration creates two transaction-local temp tables at the start of its single explicit transaction, before any snapshot, copy, or delete, both `on commit drop`: `archive_required_assertions(assertion_name text primary key, gate text not null check (gate in ('pre_copy','pre_delete','post_delete')))` and `archive_assertion_results(assertion_name text primary key references archive_required_assertions(assertion_name), passed boolean not null, detail text)`. Registry rows are inserted by one literal `insert ... values` statement. `0004` registers only `pre_copy` (3 rows) and `pre_delete` (28 rows); it performs no delete, so it has no `post_delete` gate. `0006` registers all three gates: `pre_copy` (3), `pre_delete` (28), and `post_delete` (9), 40 rows in total. Use `arc_*` candidate tables and a `delete_log(table_name text, id uuid)` table, also created transaction-locally in `0006`. Because both migrations run in one explicit transaction, these tables are stable for the whole migration and disappear at commit or rollback.

*Registration check.* Immediately after registration, and before the first snapshot or copy, the migration asserts that the registered row count for each gate equals the hard-coded expected count (`pre_copy` = 3 and `pre_delete` = 28 in `0004`; 3, 28, and `post_delete` = 9 in `0006`). Any mismatch raises. A required assertion therefore cannot be dropped from the registry without failing the migration.

*Recording a result.* Each assertion is one statement that computes its condition, inserts exactly one row `(assertion_name, passed, detail)` into `archive_assertion_results` with `passed` equal to `(actual = expected)` (for count checks, `count(*) = 0` or the exact expected count; for `EXCEPT ALL` checks, `count(*) = 0` over the symmetric-difference query; for `pg_constraint` checks, zero referencing constraints), and stores the observed count in `detail`. Nullable `user_id` (all four tables) and nullable `fingerprint` (`findings` and `findings_legacy_archive` only) are new fields and are compared with `is distinct from`; the existing `scan_id` and `finding_id` relationship columns are compared directly and against their archive parents exactly as listed in the block text below. Because `assertion_name` is the primary key, recording the same assertion twice raises a unique violation and rolls back the migration; because of the foreign key, recording an unregistered name raises and rolls back. A missing result leaves a registered row with no matching result row.

*Gate check.* A gate succeeds only when the statement below returns zero failures for that gate, executed after every assertion belonging to the gate has recorded its result (in the migration the literal gate name and expected count are substituted for `:'gate'`, because the migration runs through the Node PostgreSQL driver, not psql):

```sql
-- Gate check, run with gate = 'pre_copy' | 'pre_delete' | 'post_delete'
-- and expected = the hard-coded count for that gate (3 | 28 | 9).
select count(*) filter (where r.gate = :'gate') as registered,
       count(*) filter (where r.gate = :'gate'
                        and x.assertion_name is null) as missing_results,
       count(*) filter (where r.gate = :'gate'
                        and x.passed is not true) as failed_results
from archive_required_assertions r
left join archive_assertion_results x using (assertion_name);
-- Gate passes only when registered = expected, missing_results = 0, failed_results = 0.
```

*A gate passes only if all of the following hold:* (a) `registered` equals the hard-coded expected count for the gate; (b) `missing_results = 0` — every registered assertion of the gate has a recorded result; (c) `failed_results = 0` — every recorded result has `passed = true`; (d) no duplicate or unregistered result exists (enforced by the primary key and foreign key above). A gate check runs as a `do` block that raises an exception listing `registered`, `expected`, `missing_results`, and `failed_results` when any condition fails; the exception aborts the whole migration transaction. An omitted assertion can therefore never let a gate pass: it shows up as `missing_results > 0` and, if it was also removed from the registry, as `registered < expected`.

*Gate sequence and destruction safety.* In `0004`: register `pre_copy` and `pre_delete`; evaluate the `pre_copy` assertions; require the `pre_copy` gate to pass before any copy; copy; evaluate the `pre_delete` assertions; require the `pre_delete` gate to pass; commit. In `0006`: register all three gates; evaluate `pre_copy`; require the gate to pass before any copy; copy; evaluate `pre_delete`; require the gate to pass before the first `DELETE`; execute the child-first deletes into `delete_log`; evaluate `post_delete`; require the gate to pass; then apply constraints and commit. No `0006` deletion executes before `pre_delete` passes. A failed `post_delete` assertion raises, and because every delete is inside the same `0006` transaction, PostgreSQL rolls back the whole transaction: all deleted live rows are restored, `delete_log` and the `0006` copy disappear, committed `0004` archive rows stay, and no constraint is added. There is no path in which deletes are committed without a passing `post_delete` gate.

*Required-assertion registry (`gate` — `assertion_name` — expected).*

| Gate | Registered assertion names | Count |
|---|---|---|
| `pre_copy` | `pre_copy.findings_parent_scan` (0), `pre_copy.verifications_parents` (0), `pre_copy.events_zero_candidates` (0) | 3 |
| `pre_delete` — `scans` | `pre_delete.scans_missing` (0), `pre_delete.scans_duplicate_source` (0), `pre_delete.scans_duplicate_archive` (0), `pre_delete.scans_conflicting` (0), `pre_delete.scans_except_all` (0), `pre_delete.scans_anti_cascade` (0) | 6 |
| `pre_delete` — `findings` | `pre_delete.findings_missing` (0), `pre_delete.findings_duplicate_source` (0), `pre_delete.findings_duplicate_archive` (0), `pre_delete.findings_conflicting` (0), `pre_delete.findings_archive_parent_scan` (0), `pre_delete.findings_except_all` (0), `pre_delete.findings_anti_cascade` (0) | 7 |
| `pre_delete` — `finding_verifications` | `pre_delete.verifications_missing` (0), `pre_delete.verifications_duplicate_source` (0), `pre_delete.verifications_duplicate_archive` (0), `pre_delete.verifications_conflicting` (0), `pre_delete.verifications_archive_parents` (0), `pre_delete.verifications_except_all` (0), `pre_delete.verifications_no_dependent_fk` (0) | 7 |
| `pre_delete` — `finding_events` | `pre_delete.events_missing` (0), `pre_delete.events_duplicate_source` (0), `pre_delete.events_duplicate_archive` (0), `pre_delete.events_conflicting` (0), `pre_delete.events_archive_parent_finding` (0), `pre_delete.events_except_all` (0), `pre_delete.events_zero_candidates` (0), `pre_delete.events_no_dependent_fk` (0) | 8 |
| `post_delete` | `post_delete.scans_null_owner` (0), `post_delete.findings_null_owner` (0), `post_delete.verifications_null_owner` (0), `post_delete.events_null_owner` (0), `post_delete.scans_delete_count` (exact candidate count, `count(*) = count(distinct id)`), `post_delete.findings_delete_count`, `post_delete.verifications_delete_count`, `post_delete.events_delete_count` (same), `post_delete.delete_log_subset` (0 unexpected) | 9 |

`pre_delete.verifications_no_dependent_fk` and `pre_delete.events_no_dependent_fk` assert 0 rows in `pg_constraint` where `confrelid` is the live table and `contype = 'f'`, so the "no table references it, so anti-cascade has no rows to detect" premise is checked rather than assumed. The `<table>_conflicting` and `<table>_except_all` checks together cover content equality between live candidate rows and archive rows. `post_delete.delete_log_subset` asserts every `delete_log` row names one of the four tables and its id belongs to that table's `arc_*` candidate set, so a deletion outside the snapshot fails the gate. The `finding_events` archive column list remains a stated open item (C.7.2): the events assertions compare exactly the columns defined in that list, so the list must be fixed before `0006` is written and the two must not diverge. The explicit common columns are listed in each `EXCEPT ALL` comparison; archive metadata columns are excluded.

**1. `scans_legacy_archive`.** No `scan_id` or `finding_id` exists on this root table, so those two preservation checks are not applicable; `id` preservation is proved by both directions of the row comparison. Parent existence is not applicable because `scans` has no parent. Required checks:

```sql
select count(*) as candidate_scans from pg_temp.arc_scans;
select count(*) as missing_scans from pg_temp.arc_scans c
where not exists (select 1 from scans_legacy_archive a where a.id = c.id);
select count(*) as duplicate_source_scans from (
  select id from pg_temp.arc_scans group by id having count(*) > 1
) d;
select count(*) as duplicate_archive_scans from (
  select id from scans_legacy_archive group by id having count(*) > 1
) d;
select count(*) as conflicting_scans from pg_temp.arc_scans c
join scans_legacy_archive a using (id)
where a.user_id is distinct from c.user_id;
(
  select id, host, score, grade, totals, checks, created_at,
         scoring_version, coverage, complete, user_id
  from pg_temp.arc_scans
  except all
  select id, host, score, grade, totals, checks, created_at,
         scoring_version, coverage, complete, user_id
  from scans_legacy_archive
  where id in (select id from pg_temp.arc_scans)
)
union all
(
  select id, host, score, grade, totals, checks, created_at,
         scoring_version, coverage, complete, user_id
  from scans_legacy_archive
  where id in (select id from pg_temp.arc_scans)
  except all
  select id, host, score, grade, totals, checks, created_at,
         scoring_version, coverage, complete, user_id
  from pg_temp.arc_scans
);
-- Anti-cascade before deleting scans: must be zero.
select count(*) as live_scan_children from (
  select 1 from findings f join pg_temp.arc_scans c on c.id = f.scan_id
  union all
  select 1 from finding_verifications v join pg_temp.arc_scans c on c.id = v.scan_id
) x;
```

After the candidate scans are deleted in `0006`, two `post_delete` assertions must pass: `post_delete.scans_null_owner` (`select count(*) from scans where user_id is null` is zero) and `post_delete.scans_delete_count` (`select count(*) from pg_temp.delete_log where table_name = 'scans'` equals `select count(*) from pg_temp.arc_scans`, and `count(*) = count(distinct id)` in `delete_log` for `scans`). In `0004`, the candidate count must remain live and archived; no delete occurs and no `post_delete` gate is registered.

**2. `findings_legacy_archive`.** Required checks:

```sql
select count(*) as candidate_findings from pg_temp.arc_findings;
select count(*) as missing_findings from pg_temp.arc_findings c
where not exists (select 1 from findings_legacy_archive a where a.id = c.id);
select count(*) as duplicate_source_findings from (
  select id from pg_temp.arc_findings group by id having count(*) > 1
) d;
select count(*) as duplicate_archive_findings from (
  select id from findings_legacy_archive group by id having count(*) > 1
) d;
select count(*) as conflicting_findings from pg_temp.arc_findings c
join findings_legacy_archive a using (id)
where a.scan_id is distinct from c.scan_id
   or a.user_id is distinct from c.user_id
   or a.fingerprint is distinct from c.fingerprint;
select count(*) as bad_finding_scan from pg_temp.arc_findings c
join findings_legacy_archive a using (id)
where a.scan_id is distinct from c.scan_id
   or not exists (select 1 from scans_legacy_archive s where s.id = a.scan_id);
(
  select id, scan_id, rule, asset, location, severity, confidence, evidence,
         detection_method, summary, why_it_matters, remediation, cwe, cve,
         lifecycle_state, first_detected, last_detected, created_at,
         updated_at, user_id, fingerprint
  from pg_temp.arc_findings
  except all
  select id, scan_id, rule, asset, location, severity, confidence, evidence,
         detection_method, summary, why_it_matters, remediation, cwe, cve,
         lifecycle_state, first_detected, last_detected, created_at,
         updated_at, user_id, fingerprint
  from findings_legacy_archive
  where id in (select id from pg_temp.arc_findings)
)
union all
(
  select id, scan_id, rule, asset, location, severity, confidence, evidence,
         detection_method, summary, why_it_matters, remediation, cwe, cve,
         lifecycle_state, first_detected, last_detected, created_at,
         updated_at, user_id, fingerprint
  from findings_legacy_archive
  where id in (select id from pg_temp.arc_findings)
  except all
  select id, scan_id, rule, asset, location, severity, confidence, evidence,
         detection_method, summary, why_it_matters, remediation, cwe, cve,
         lifecycle_state, first_detected, last_detected, created_at,
         updated_at, user_id, fingerprint
  from pg_temp.arc_findings
);
-- Anti-cascade before deleting findings: must be zero.
select count(*) as live_finding_children from (
  select 1 from finding_verifications v join pg_temp.arc_findings c on c.id = v.finding_id
  union all
  select 1 from finding_events e join pg_temp.arc_findings c on c.id = e.finding_id
) x;
```

`finding_id` preservation is not applicable to `findings` itself (its key is `id`); `scan_id` is checked above and against the archive parent. After delete in `0006`, `post_delete.findings_null_owner` (`select count(*) from findings where user_id is null` is zero) and `post_delete.findings_delete_count` (the `findings` `delete_log` count equals the candidate count with no duplicate IDs) must pass.

**3. `finding_verifications_legacy_archive`.** Required checks:

```sql
select count(*) as candidate_verifications from pg_temp.arc_verifications;
select count(*) as missing_verifications from pg_temp.arc_verifications c
where not exists (select 1 from finding_verifications_legacy_archive a where a.id = c.id);
select count(*) as duplicate_source_verifications from (
  select id from pg_temp.arc_verifications group by id having count(*) > 1
) d;
select count(*) as duplicate_archive_verifications from (
  select id from finding_verifications_legacy_archive group by id having count(*) > 1
) d;
select count(*) as conflicting_verifications from pg_temp.arc_verifications c
join finding_verifications_legacy_archive a using (id)
where a.finding_id is distinct from c.finding_id
   or a.scan_id is distinct from c.scan_id
   or a.user_id is distinct from c.user_id;
select count(*) as bad_verification_links from pg_temp.arc_verifications c
join finding_verifications_legacy_archive a using (id)
where a.finding_id is distinct from c.finding_id
   or a.scan_id is distinct from c.scan_id
   or not exists (select 1 from findings_legacy_archive f where f.id = a.finding_id)
   or not exists (select 1 from scans_legacy_archive s where s.id = a.scan_id);
(
  select id, finding_id, scan_id, result, reason, evidence_before,
         evidence_after, verified_at, created_at, user_id
  from pg_temp.arc_verifications
  except all
  select id, finding_id, scan_id, result, reason, evidence_before,
         evidence_after, verified_at, created_at, user_id
  from finding_verifications_legacy_archive
  where id in (select id from pg_temp.arc_verifications)
)
union all
(
  select id, finding_id, scan_id, result, reason, evidence_before,
         evidence_after, verified_at, created_at, user_id
  from finding_verifications_legacy_archive
  where id in (select id from pg_temp.arc_verifications)
  except all
  select id, finding_id, scan_id, result, reason, evidence_before,
         evidence_after, verified_at, created_at, user_id
  from pg_temp.arc_verifications
);
```

`scan_id` and `finding_id` are both preserved and both archive parents exist. No table has a foreign key to `finding_verifications` (asserted by `pre_delete.verifications_no_dependent_fk`), so anti-cascade has no child rows; the exact delete count below proves no unintended rows were removed. After delete in `0006`, `post_delete.verifications_null_owner` (`select count(*) from finding_verifications where user_id is null` is zero) and `post_delete.verifications_delete_count` (the `finding_verifications` `delete_log` count equals the candidate count with no duplicate IDs) must pass.

**4. `finding_events_legacy_archive`.** The legacy candidate count is expected to be zero; a nonzero count aborts before copy/delete. The same checks run regardless:

```sql
select count(*) as candidate_events from pg_temp.arc_events;
select count(*) as missing_events from pg_temp.arc_events c
where not exists (select 1 from finding_events_legacy_archive a where a.id = c.id);
select count(*) as duplicate_source_events from (
  select id from pg_temp.arc_events group by id having count(*) > 1
) d;
select count(*) as duplicate_archive_events from (
  select id from finding_events_legacy_archive group by id having count(*) > 1
) d;
select count(*) as conflicting_events from pg_temp.arc_events c
join finding_events_legacy_archive a using (id)
where a.finding_id is distinct from c.finding_id
   or a.user_id is distinct from c.user_id
   or a.from_state is distinct from c.from_state
   or a.to_state is distinct from c.to_state
   or a.note is distinct from c.note
   or a.actor is distinct from c.actor
   or a.created_at is distinct from c.created_at;
select count(*) as bad_event_parents from pg_temp.arc_events c
join finding_events_legacy_archive a using (id)
where a.finding_id is distinct from c.finding_id
   or not exists (select 1 from findings_legacy_archive f where f.id = a.finding_id);
(
  select id, user_id, finding_id, from_state, to_state, note, actor, created_at
  from pg_temp.arc_events
  except all
  select id, user_id, finding_id, from_state, to_state, note, actor, created_at
  from finding_events_legacy_archive
  where id in (select id from pg_temp.arc_events)
)
union all
(
  select id, user_id, finding_id, from_state, to_state, note, actor, created_at
  from finding_events_legacy_archive
  where id in (select id from pg_temp.arc_events)
  except all
  select id, user_id, finding_id, from_state, to_state, note, actor, created_at
  from pg_temp.arc_events
);
```

`scan_id` is not applicable to events; `finding_id` and archive-parent existence are checked above. No table references `finding_events` (asserted by `pre_delete.events_no_dependent_fk`), so anti-cascade has no child rows. After delete in `0006`, `post_delete.events_null_owner` (`select count(*) from finding_events where user_id is null` is zero) and `post_delete.events_delete_count` (the `finding_events` `delete_log` count equals the candidate count with no duplicate IDs) must pass.

**Deletion order and anti-cascade assertion (only in `0006`, only after the `pre_delete` gate passes and before the `post_delete` gate).**

1. Delete `finding_events` candidates and append returned IDs to `pg_temp.delete_log`.
2. Delete `finding_verifications` candidates and append returned IDs.
3. Delete `findings` candidates only if no live verification/event child remains, and append returned IDs.
4. Delete `scans` candidates only if no live finding/verification child remains, and append returned IDs.

For each table, the exact affected-row assertion is:

```sql
select table_name,
       count(*) as deleted_rows,
       count(distinct id) as distinct_deleted_ids
from pg_temp.delete_log
group by table_name;
-- Each table must equal its candidate count in pg_temp.arc_* and
-- count(*) must equal count(distinct id); any mismatch fails the gate.
```

Each of the four table rows above records one `post_delete.<table>_delete_count` result with `passed = (deleted_rows = candidate count and deleted_rows = distinct_deleted_ids)`; a table with no `delete_log` row is a failure because the expected candidate count is compared against `coalesce(deleted_rows, 0)` and a missing result also fails the `post_delete` gate. `post_delete.delete_log_subset` records the unexpected-deletion check. Immediately after these four assertions, the `post_delete` gate runs; `0006` applies constraints and commits only if the gate passes.

Never delete a live row merely because a matching parent exists in the archive, and never delete a parent before all children are archived and removed. In `0004`, no deletion occurs at all. In `0006`, any exception — including any failed `post_delete` assertion — rolls back the whole `0006` transaction: every deleted live row returns, `delete_log` and the `0006` copy vanish, committed `0004` archive rows and all live rows remain as they were before `0006`, and no partial deletion or partially added constraint from the failed `0006` transaction remains.

### C.9.5 Finding 5 — role membership and effective privilege gates

Extend `scripts/verify-rls.mjs` in both modes (`--pre` before `0006`; `--post` after `0007`). Each query must return the exact expected result; any row outside the expectation fails the gate and leaves the app fail-closed `503`.

**Expected results.**

| Check | `--pre` (after operator enables LOGIN, before `0006`) | `--post` (after `0007`) |
|---|---|---|
| Connection/current user | `kernscan_app`, `CONNECT` true | `kernscan_app`, `CONNECT` true |
| Flags | `rolsuper=false`, `rolbypassrls=false`, `rolcreaterole=false`, `rolcreatedb=false`, `rolreplication=false`, `rolinherit=false`, `rolcanlogin=true` | Same |
| Membership closure | Only `kernscan_app` itself; zero other roles | Same |
| Role-assumption capability (PG15: `MEMBER`; PG16+: `SET`) | Zero other roles | Same |
| Object ownership | Zero schemas/tables/sequences/functions owned | Same |
| Database/schema | Database `TEMP=false`, `CREATE=false`; schema `public` `USAGE=true`, `CREATE=false`; no other non-system schema privileges | Same |
| Tables | Zero privileges on every table, including archives, for app and `PUBLIC`; RLS disabled | Exact C.9.2 matrix only; no archives/`schema_migrations`; no `TRUNCATE`/`REFERENCES`/`TRIGGER`; six RLS tables enabled and forced |
| Sequences | Zero | Zero, or exact required sequence `USAGE`/`SELECT` only |
| Functions | No `EXECUTE` on non-built-in or `SECURITY DEFINER` functions (including through `PUBLIC`); allowlist empty | Exactly the explicit C.9.5 allowlist (empty by default); no `SECURITY DEFINER`; no `PUBLIC` `EXECUTE` on non-built-in functions |
| Default ACLs | Zero grants to app or `PUBLIC` | Same |
| Auth/session | Unavailable (`503`); no table access | `users` select/insert/update and `sessions` select/insert/delete succeed; logout delete succeeds |

**Required catalog queries.**

```sql
-- Server version gate (read first): the verifier and the 0007 assertion
-- block abort when server_version_num < 150000. Minimum: PostgreSQL 15.
select current_setting('server_version_num')::int as server_version_num;

-- Direct/indirect membership closure (all supported versions; uses only
-- PG15-compatible pg_auth_members.roleid/member columns): expected zero
-- rows other than kernscan_app.
with recursive m(roleid) as (
  select oid from pg_roles where rolname = 'kernscan_app'
  union
  select am.roleid from pg_auth_members am join m on am.member = m.roleid
)
select r.rolname
from m join pg_roles r on r.oid = m.roleid
where r.rolname <> 'kernscan_app';

-- Role-assumption capability (expected zero rows). pg_has_role(..., 'SET')
-- exists only on PostgreSQL 16+; on PostgreSQL 15 the check MUST use
-- 'MEMBER' and must never construct or execute the 'SET' form. Run exactly
-- one of the two statements, chosen from server_version_num:
--   server_version_num <  160000 (PostgreSQL 15):  'MEMBER'
--   server_version_num >= 160000 (PostgreSQL 16+): 'SET'
select r.rolname
from pg_roles r
where r.rolname <> 'kernscan_app'
  and pg_has_role('kernscan_app', r.oid, 'MEMBER'); -- PG15 branch only

select r.rolname
from pg_roles r
where r.rolname <> 'kernscan_app'
  and pg_has_role('kernscan_app', r.oid, 'SET');    -- PG16+ branch only

-- Object ownership by app (expected zero rows).
select 'schema' as kind, nspname as name from pg_namespace n join pg_roles r on r.oid=n.nspowner where r.rolname='kernscan_app'
union all
select 'relation', c.relname from pg_class c join pg_roles r on r.oid=c.relowner where r.rolname='kernscan_app'
union all
select 'function', p.proname from pg_proc p join pg_roles r on r.oid=p.proowner where r.rolname='kernscan_app';

-- Function allowlist and ACL decomposition. The allowlist is a statement-
-- scoped inline CTE, NOT a temp table: verify-rls.mjs keeps the allowlist
-- as one configured array (empty by default) and renders it into this CTE
-- in every statement that reads it, so each statement is complete under
-- autocommit and nothing depends on session state or table lifetime.
-- Exact match on schema, name, and pg_get_function_identity_arguments; no
-- wildcards, no schema-wide grants, no PUBLIC. An entry is added only for
-- a verified, required, extension-owned, non-SECURITY DEFINER function
-- after explicit approval. Built-ins in pg_catalog/information_schema are
-- excluded; PUBLIC is grantee OID 0. Empty allowlist = zero rows of CTE.
with recursive
app_role(oid) as (
  select oid from pg_roles where rolname = 'kernscan_app'
),
membership_closure(oid) as (
  select oid from app_role
  union
  select am.roleid
  from pg_auth_members am
  join membership_closure mc on mc.oid = am.member
),
function_allowlist(schema_name, function_name, identity_args, reason) as (
  select null::text, null::text, null::text, null::text where false
  -- To approve an exact entry, replace the line above with:
  -- select * from (values ('extschema'::text, 'extfn'::text, 'argtype'::text, 'reason'::text)) v
),
function_acl as (
  select p.oid,
         a.grantee,
         a.privilege_type
  from pg_proc p
  cross join lateral aclexplode(
    coalesce(p.proacl, acldefault('f', p.proowner))
  ) a
)
select n.nspname, p.proname,
       pg_get_function_identity_arguments(p.oid) as identity_args,
       p.prosecdef,
       has_function_privilege('kernscan_app', p.oid, 'EXECUTE') as effective_app_exec,
       exists (
         select 1 from function_acl fa, app_role ar
         where fa.oid = p.oid and fa.grantee = ar.oid
           and fa.privilege_type = 'EXECUTE'
       ) as direct_app_exec,
       exists (
         select 1 from function_acl fa
         where fa.oid = p.oid and fa.grantee = 0
           and fa.privilege_type = 'EXECUTE'
       ) as public_exec,
       exists (
         select 1 from function_acl fa
         join membership_closure mc on mc.oid = fa.grantee
         cross join app_role ar
         where fa.oid = p.oid and fa.grantee <> ar.oid
           and fa.privilege_type = 'EXECUTE'
       ) as inherited_membership_exec,
       exists (
         select 1 from function_allowlist al
         where al.schema_name = n.nspname
           and al.function_name = p.proname
           and al.identity_args = pg_get_function_identity_arguments(p.oid)
       ) as allowlisted
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname not in ('pg_catalog', 'information_schema')
  and n.nspname not like 'pg_toast%';

-- Expected: every returned row has prosecdef=false, public_exec=false,
-- inherited_membership_exec=false, and if effective_app_exec or
-- direct_app_exec is true then allowlisted=true. Non-allowlisted rows must
-- have all three execution columns false. Every allowlist entry must match
-- exactly one existing extension-owned non-SECURITY DEFINER function; an
-- unmatched allowlist entry is a failure. The verifier rejects a duplicate
-- (schema_name, function_name, identity_args) triple in its configured
-- array before rendering, and the next statement fails an entry matching
-- zero or more than one live function.

-- Default ACL grants to app/PUBLIC (expected zero rows).
select d.defaclobjtype, a.grantee,
       case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as grantee_name
from pg_default_acl d
cross join lateral aclexplode(d.defaclacl) a
where a.grantee = 0
   or a.grantee = (select oid from pg_roles where rolname = 'kernscan_app');

-- RLS flags for the six tables (post expected: both true for each).
select c.relname, c.relrowsecurity, c.relforcerowsecurity
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public'
  and c.relname in ('findings','finding_verifications','finding_events','scans','ownership_challenges','domain_grants');
```

**PostgreSQL 15/16+ role-capability branch (Finding 11).** The membership-closure query always runs and uses only PG15-compatible `pg_auth_members.roleid`/`member` columns (never the PG16-only `set_option`/`inherit_option`/`grantor` options). The capability query is selected by version: `scripts/verify-rls.mjs` reads `current_setting('server_version_num')::int` once, aborts when it is below `150000`, and sends the `MEMBER` form when it is below `160000` (PostgreSQL 15) and the `SET` form when it is `160000` or higher (PostgreSQL 16+). It never constructs or sends the `SET` form to a PostgreSQL 15 server, which would fail with an invalid `pg_has_role` capability. Any reachable role at all fails the zero-membership posture — the closure query rejects every other role, so superuser, `BYPASSRLS`, `CREATEROLE`, `CREATEDB`, `REPLICATION`, and any role owning objects are unreachable — and the capability query additionally catches any other role `kernscan_app` could assume. The `0007` assertion block (C.1) performs the same version check and branch inside a `do` block, choosing the capability literal from `current_setting('server_version_num')::int` and running the check through `execute format(...)` so only the branch valid for the running server is ever constructed or executed; the security requirement is identical on both versions and is not weakened for compatibility.

The verification script must assert effective, direct, inherited-membership, and PUBLIC privileges separately for tables, schemas, databases, and functions. PUBLIC is always inspected through `aclexplode(...)` with `grantee = 0`, never through `has_*_privilege('public', ...)`. It must fail on any extra privilege, any membership row, any owned object, any unexpected function `EXECUTE`, any PUBLIC grant on a non-built-in function, and any `SECURITY DEFINER` function in an application path. The only permitted non-built-in function grants are exact entries in the explicit `function_allowlist` (empty by default); the verifier must not fail solely because an explicitly approved, documented allowlist entry is legitimately executable. `0007` itself asserts the same boundaries before commit; a mismatch rolls back grants and RLS together.

**Function allowlist (Findings 9 and 12).** The allowlist is an explicit verifier input, empty by default; it is not an application table and it grants nothing by itself. It is never stored in a temporary table: it lives as one configured array in `scripts/verify-rls.mjs` and is rendered as a statement-scoped `function_allowlist` CTE into each statement that reads it (the ACL decomposition query and the exact-match query above), so every statement is self-contained under autocommit, no `create temp table` is issued, and no `on commit drop` lifetime applies. An entry is added only after the actual schema/runtime code proves the exact function is required and design review approves it. An entry must match one extension-owned, non-`SECURITY DEFINER` function by exact schema, name, and `pg_get_function_identity_arguments`; no wildcards, no schema-wide grants, and no `PUBLIC` `EXECUTE`; the configured array must not contain a duplicate triple, and an entry matching zero or more than one live function fails. The only legitimate allowlist entries currently anticipated are extension-owned functions an approved PostgreSQL extension requires the application role to call; the list is empty until design review registers a specific extension, schema, function, identity arguments, and reason, and no entry is added by this revision. `0007` may grant `EXECUTE` only for an allowlisted function; every other non-built-in function is denied. Application-path `SECURITY DEFINER` functions remain prohibited.

```sql
-- Every allowlist entry must match exactly one existing extension-owned,
-- non-SECURITY DEFINER function. Expected: zero rows. The allowlist is the
-- same statement-scoped inline CTE, rendered from verify-rls.mjs's one
-- configured array (empty by default); no temp table is created and the
-- statement needs no prior session state.
with function_allowlist(schema_name, function_name, identity_args, reason) as (
  select null::text, null::text, null::text, null::text where false
  -- To approve an exact entry, replace the line above with:
  -- select * from (values ('extschema'::text, 'extfn'::text, 'argtype'::text, 'reason'::text)) v
)
select al.schema_name, al.function_name, al.identity_args, al.reason
from function_allowlist al
left join lateral (
  select count(*) as matches
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  join pg_depend d
    on d.objid = p.oid
   and d.classid = 'pg_proc'::regclass
   and d.deptype = 'e'
  where n.nspname = al.schema_name
    and p.proname = al.function_name
    and pg_get_function_identity_arguments(p.oid) = al.identity_args
    and not p.prosecdef
) m on true
where m.matches <> 1;
```

If the allowlist is empty (the default), no non-built-in function may be executable by `kernscan_app` or `PUBLIC`. When a documented entry exists, that exact function may be executable by `kernscan_app` only; it must still have `public_exec=false` and `inherited_membership_exec=false`, and no other non-built-in function may be executable.

### C.9.6 Traceability of findings 1–13

| Finding | Normative resolution | Required verification |
|---|---|---|
| 1. Schema naming | §C.1, §C.9.1; key `(user_id, asset, rule, fingerprint)` | Column/index queries; no `asset_key`/`rule_key`; `fingerprint` non-null after `0006` |
| 2. Pre-RLS permissions/availability | §C.1 (`0005`), §C.2, §C.9.2 matrix | Pre-`0007` zero privileges incl. `PUBLIC`; exact 503 per route; catalog-only health; post-`0007` auth/session operations |
| 3. RLS threat model | §C.7.1, §C.9.3 | Expected mutable-GUC bypass test recorded as limitation; no-context/foreign-context/WITH CHECK tests; no `SECURITY DEFINER` |
| 4. Archive ordering/integrity | §C.1 (`0004`/`0006`), §C.9.4 | Copy order; registered required assertions for missing/orphan/relationship/duplicate/null-owner checks all zero; anti-cascade delete counts; any failed, missing, duplicate, or unregistered assertion aborts the migration |
| 5. Role membership/effective privileges | §C.4, §C.9.5 | Exact pre/post table; recursive membership closure zero; role-assumption capability zero in its version-branched form (`MEMBER` PostgreSQL 15 / `SET` PostgreSQL 16+); ownership zero; function/default-ACL zero; extra privilege fails |
| 6. `0004` column order | §C.1, §C.9.1, §C.9.4, §C.9.7 | Nullable `user_id`/`fingerprint` created before predicate; archives contain nullable columns; baseline rows archived as null-owner with original IDs/relationships |
| 7. Migration transaction boundaries | §C.1, §C.2, §C.5, §C.9.4, §C.9.7 | `0004`/`0006` independent atomic transactions; failed `0006` keeps committed `0004` archives and live rows; no deletion before the `pre_delete` gate passes; a failed `post_delete` assertion rolls back every `0006` delete |
| 8. PUBLIC privilege checks | §C.4, §C.9.2, §C.9.5, §C.9.7 | `aclexplode`/grantee OID `0`; effective, direct, inherited, and PUBLIC separated; no `has_*_privilege('public', ...)` |
| 9. Function allowlist | §C.9.2, §C.9.5, §C.9.7 | Exact allowlist (inline statement-scoped CTE, Finding 12) empty by default; extension-owned non-`SECURITY DEFINER`; no PUBLIC; unexpected grants fail |
| 10. Archive verification | §C.9.4, §C.9.7 | Explicit per-table required assertions (registered, recorded, gate-checked) for candidate/missing/duplicate/`EXCEPT ALL`/relationship/parent/null-owner/anti-cascade/exact-delete checks across all four archives |
| 11. PostgreSQL 15 role checks | §C.1 (`0007`), §C.9.5, §C.9.7, §C.9.8; §A.7 item 40 | `server_version_num` read and aborts below `150000`; recursive `pg_auth_members` closure runs on both versions; PostgreSQL 15 uses `MEMBER`, PostgreSQL 16+ uses `SET`; `SET` form never constructed or executed on PostgreSQL 15; zero-membership posture unchanged |
| 12. Temporary allowlist lifetime | §C.9.5, §C.9.7, §C.9.8; §A.7 item 41 | No `create temp table function_allowlist` remains; allowlist rendered as inline `function_allowlist` CTE per statement; ACL and exact-match queries return the same result under autocommit with an empty allowlist and with an approved entry; exact match, extension-owned, non-`SECURITY DEFINER`, no `PUBLIC` `EXECUTE`, `TEMP=false` |
| 13. Fail-closed archive assertions | §C.1 (`0004`/`0006`), §C.4, §C.9.4, §C.9.7, §C.9.8; §A.7 item 42 | Omitting any required assertion or its result fails the gate; failed result fails the gate; duplicate or unregistered result raises; registered count equals 3/28/9; no `0006` delete before `pre_delete` passes; a failed `post_delete` assertion rolls back every delete; `0004`/`0006` remain independent transactions; all four archive tables and zero-event expectation covered |

### C.9.7 Resolution of findings 6–13

- **Finding 6.** `0004` adds nullable `user_id` to `scans`, `findings`, `finding_verifications`, `finding_events` and nullable `fingerprint` to `findings` before evaluating `user_id is null`. Archive tables include nullable `user_id` on all four and nullable `fingerprint` on `findings_legacy_archive`. Baseline rows are copied as null-owner records with `NULL` legacy values; original `id`, `scan_id`, and `finding_id` are explicit. C.9.4 verifies the copy per table.
- **Finding 7.** `0004` and `0006` are separate independently atomic migrations. A failed `0006` rolls back only `0006`; committed `0004` expansion/archive copies and live rows remain. `0006` deletes nothing before the `pre_delete` gate passes (every required C.9.4 assertion recorded with `passed = true`), and a failed `post_delete` assertion rolls back every delete made in `0006`.
- **Finding 8.** Every PUBLIC check uses `aclexplode(coalesce(relacl/proacl/defaultacl, acldefault(...)))` with `grantee = 0`; effective, direct, inherited, and PUBLIC grants are reported separately. Passing the pseudo-role name `public` to `has_*_privilege` is prohibited.
- **Finding 9.** C.9.5 defines an explicit function allowlist, empty by default, exact-signature and extension-owned, non-`SECURITY DEFINER`, with no PUBLIC grant. The verifier rejects all unexpected function privileges but accepts an approved exact entry. Its storage is revised by Finding 12 below (inline CTE, not a temp table).
- **Finding 10.** C.9.4 contains explicit executable checks for each of the four archive tables, not a generic instruction to repeat checks. Each check is now a registered assertion under Finding 13 below.
- **Finding 11.** C.9.5, C.9.8, and the `0007` assertion block read `server_version_num` and abort below `150000`; the recursive `pg_auth_members` closure runs on both supported versions; the capability check uses `'MEMBER'` on PostgreSQL 15 and `'SET'` on PostgreSQL 16+, and the `'SET'` form is never constructed or executed on PostgreSQL 15. The zero-membership posture (no reachable or assumable superuser, `BYPASSRLS`, `CREATEROLE`, `CREATEDB`, or object-owning role) is identical on both versions.
- **Finding 12.** C.9.5 no longer creates `pg_temp.function_allowlist` and no longer uses `on commit drop`. The allowlist is a statement-scoped inline CTE rendered from `verify-rls.mjs`'s single configured array (empty by default) into every statement that reads it, so each statement is self-contained under autocommit; matching stays exact on schema, name, and identity arguments, extension-owned, non-`SECURITY DEFINER`, with no `PUBLIC` `EXECUTE`, duplicate triples rejected, zero-or-multiple matches failing, and `TEMP=false` unchanged.
- **Finding 13.** C.9.4 defines `archive_required_assertions` and `archive_assertion_results`, registers every required assertion by name per gate (`pre_copy` 3, `pre_delete` 28, `post_delete` 9), requires exactly one `passed` result per registered name, and passes a gate only when the registered count equals its hard-coded expected count and there are no missing, failed, duplicate, or unregistered results. `0004` runs `pre_copy` and `pre_delete`; `0006` runs `pre_copy`, `pre_delete` before any delete, and `post_delete` before constraints and commit. A failed `post_delete` assertion raises and rolls back the whole `0006` transaction. `0004` and `0006` keep independent transactions.

### C.9.8 PostgreSQL compatibility

Minimum supported PostgreSQL version for the verifier and migrations: **PostgreSQL 15** (`server_version_num >= 150000`). Both `scripts/verify-rls.mjs` and the `0007` assertion block read `current_setting('server_version_num')::int` explicitly and abort below `150000`. Queries use `aclexplode` and `acldefault` (available before 15), recursive CTEs, `pg_auth_members.roleid/member` (PG15-compatible columns only; the PG16 `set_option`/`inherit_option`/`grantor` columns are never referenced), `pg_get_function_identity_arguments`, `pg_default_acl`, and `pg_depend`. Privilege types checked are limited to `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, and `TRIGGER`; PostgreSQL 17-only types such as `MAINTAIN` are not assumed or queried.

*Role-capability compatibility (Finding 11).* `pg_has_role(role, target, 'SET')` is PostgreSQL 16+; on PostgreSQL 15 it errors with an invalid capability. Every capability check is therefore version-branched: PostgreSQL 15 (`server_version_num < 160000`) uses `'MEMBER'`, PostgreSQL 16+ (`>= 160000`) uses `'SET'`. The recursive direct-and-indirect membership closure runs unconditionally on both versions and is what enforces the zero-membership posture; the version-specific capability check is additional. Never execute the `'SET'` check on PostgreSQL 15, and never weaken the check on either version.

*Statement-scoped allowlist (Finding 12).* The `function_allowlist` CTE is inlined into each statement that reads it and rendered from the verifier's single configured array; there is no `create temp table` and no `on commit drop` table, so every query is correct under autocommit and the verifier never depends on a prior session or transaction. `TEMP=false` for `kernscan_app` remains unchanged.

*Transaction boundaries (Finding 13).* The archive assertion tables in C.9.4 are transaction-local and are created inside the single explicit transaction each of `0004` and `0006` runs in; they are never created under autocommit. `0004` and `0006` remain independent transactions and neither shares the other's temp tables or assertion state.

*Compatibility of the archive queries.* The C.9.4 assertion queries use `insert ... select`, `count(*) filter (...)`, `left join ... using`, `pg_constraint`, `pg_temp`, and `do` blocks, all available in PostgreSQL 15; no PostgreSQL 16+ syntax or catalog column is used.
