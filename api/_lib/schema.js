/* ============================================================
   kernscan - durable storage schema guard.

   Production databases can be provisioned long before a table
   was introduced (or with only part of db/schema.sql applied).
   Before the store touches Postgres we make sure every table and
   column it reads exists. Every statement is idempotent and the
   whole pass runs at most once per warm function instance; a
   failure resets it so the next request can retry.
   ============================================================ */

import { hasDb, query } from "./db.js";

// Ordered: referenced tables before the tables with foreign keys.
const TABLES = [
  `create table if not exists scans (
     id uuid primary key default gen_random_uuid(),
     host text not null,
     score int,
     grade text,
     totals jsonb not null default '{}'::jsonb,
     checks jsonb not null default '[]'::jsonb,
     created_at timestamptz not null default now()
   )`,
  `alter table scans add column if not exists score int`,
  `alter table scans add column if not exists grade text`,
  `alter table scans add column if not exists totals jsonb not null default '{}'::jsonb`,
  `alter table scans add column if not exists checks jsonb not null default '[]'::jsonb`,
  `alter table scans add column if not exists created_at timestamptz not null default now()`,
  `create table if not exists leads (
     id uuid primary key default gen_random_uuid(),
     email text not null,
     host text not null,
     scan_id uuid references scans(id) on delete set null,
     ref text,
     created_at timestamptz not null default now()
   )`,
  `alter table leads add column if not exists scan_id uuid references scans(id) on delete set null`,
  `alter table leads add column if not exists ref text`,
  `alter table leads add column if not exists created_at timestamptz not null default now()`,
  `create table if not exists rate_limits (
     key text primary key,
     window_start timestamptz not null,
     count int not null
   )`,
  `create table if not exists subscribers (
     email text primary key,
     plan text not null default 'free',
     updated_at timestamptz not null default now()
   )`,
  `create table if not exists vitals (
     id bigserial primary key,
     name text not null,
     value double precision not null,
     path text,
     viewport text,
     created_at timestamptz not null default now()
   )`,
  `create table if not exists findings (
     id uuid primary key default gen_random_uuid(),
     scan_id uuid not null references scans(id) on delete cascade,
     rule text not null,
     asset text not null,
     location text,
     severity text not null,
     confidence text not null,
     evidence jsonb not null default '[]'::jsonb,
     detection_method text not null,
     summary text not null,
     why_it_matters text,
     remediation text,
     cwe text,
     cve text,
     lifecycle_state text not null default 'open',
     first_detected timestamptz not null default now(),
     last_detected timestamptz not null default now(),
     created_at timestamptz not null default now(),
     updated_at timestamptz not null default now()
   )`,
  `alter table findings add column if not exists scan_id uuid not null references scans(id) on delete cascade`,
  `alter table findings add column if not exists rule text`,
  `alter table findings add column if not exists asset text`,
  `alter table findings add column if not exists location text`,
  `alter table findings add column if not exists severity text`,
  `alter table findings add column if not exists confidence text`,
  `alter table findings add column if not exists evidence jsonb not null default '[]'::jsonb`,
  `alter table findings add column if not exists detection_method text`,
  `alter table findings add column if not exists summary text`,
  `alter table findings add column if not exists why_it_matters text`,
  `alter table findings add column if not exists remediation text`,
  `alter table findings add column if not exists cwe text`,
  `alter table findings add column if not exists cve text`,
  `alter table findings add column if not exists lifecycle_state text not null default 'open'`,
  `alter table findings add column if not exists first_detected timestamptz not null default now()`,
  `alter table findings add column if not exists last_detected timestamptz not null default now()`,
  `alter table findings add column if not exists created_at timestamptz not null default now()`,
  `alter table findings add column if not exists updated_at timestamptz not null default now()`,
  `create table if not exists finding_verifications (
     id uuid primary key default gen_random_uuid(),
     finding_id uuid not null references findings(id) on delete cascade,
     scan_id uuid not null references scans(id) on delete cascade,
     result text not null,
     reason text,
     evidence_before jsonb not null default '{}'::jsonb,
     evidence_after jsonb not null default '{}'::jsonb,
     verified_at timestamptz not null default now(),
     created_at timestamptz not null default now()
   )`,
  `alter table finding_verifications add column if not exists finding_id uuid not null references findings(id) on delete cascade`,
  `alter table finding_verifications add column if not exists scan_id uuid not null references scans(id) on delete cascade`,
  `alter table finding_verifications add column if not exists result text`,
  `alter table finding_verifications add column if not exists reason text`,
  `alter table finding_verifications add column if not exists evidence_before jsonb not null default '{}'::jsonb`,
  `alter table finding_verifications add column if not exists evidence_after jsonb not null default '{}'::jsonb`,
  `alter table finding_verifications add column if not exists verified_at timestamptz not null default now()`,
  `alter table finding_verifications add column if not exists created_at timestamptz not null default now()`,
  `create table if not exists schema_migrations (
     version text primary key,
     applied_at timestamptz not null default now()
   )`,
  // Version marker for the idempotent store schema above. New changes add a
  // statement and a new version row rather than editing history.
  `insert into schema_migrations (version) values ('2026-12-26-store-v1') on conflict (version) do nothing`,
  `insert into schema_migrations (version) values ('2026-12-29-findings-v1') on conflict (version) do nothing`,
];

const INDEXES = [
  `create index if not exists scans_host_created_idx on scans (host, created_at desc)`,
  `create index if not exists scans_created_idx on scans (created_at desc)`,
  `create index if not exists leads_created_idx on leads (created_at desc)`,
  `create index if not exists leads_email_idx on leads (email)`,
  `create index if not exists leads_email_lower_idx on leads (lower(email))`,
  `create index if not exists leads_scan_idx on leads (scan_id)`,
  `create index if not exists vitals_name_created_idx on vitals (name, created_at desc)`,
  `create index if not exists findings_scan_idx on findings (scan_id)`,
  `create index if not exists findings_rule_idx on findings (rule)`,
  `create index if not exists findings_state_idx on findings (lifecycle_state)`,
  `create index if not exists findings_asset_idx on findings (asset)`,
  `create index if not exists finding_verifications_finding_idx on finding_verifications (finding_id)`,
  `create index if not exists finding_verifications_scan_idx on finding_verifications (scan_id)`,
];

export const STORE_SCHEMA_STATEMENTS = [...TABLES, ...INDEXES];

let ready = null;

async function run() {
  // Sequential keeps foreign-key order deterministic; a cold instance pays
  // this once and every later call on that instance is a no-op.
  for (const statement of STORE_SCHEMA_STATEMENTS) {
    await query(statement);
  }
}

export function ensureStoreSchema() {
  if (!hasDb()) return Promise.resolve(false);
  if (!ready) {
    ready = run()
      .then(() => true)
      .catch((err) => {
        ready = null;
        throw err;
      });
  }
  return ready;
}

/** Test hook: forget the per-instance "already ensured" marker. */
export function resetStoreSchemaForTests() {
  ready = null;
}
