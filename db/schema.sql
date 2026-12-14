-- Kernveil schema. Run with: npm run db:migrate (needs DATABASE_URL).
-- Every statement is idempotent, so running it twice is safe.

create table if not exists scans (
  id uuid primary key default gen_random_uuid(),
  host text not null,
  score int,
  grade text,
  totals jsonb not null default '{}'::jsonb,
  checks jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists scans_host_created_idx on scans (host, created_at desc);
create index if not exists scans_created_idx on scans (created_at desc);

create table if not exists leads (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  host text not null,
  scan_id uuid references scans(id) on delete set null,
  ref text,
  created_at timestamptz not null default now()
);

create index if not exists leads_created_idx on leads (created_at desc);
create index if not exists leads_email_idx on leads (email);
-- The FK is used when a scan is deleted (on delete set null) and when leads
-- are joined back to their scan.
create index if not exists leads_scan_idx on leads (scan_id);

-- Shared rate-limit buckets: one row per key, reset when the window lapses.
create table if not exists rate_limits (
  key text primary key,
  window_start timestamptz not null,
  count int not null
);

-- Who is on which plan. Rows are set by scripts/set-plan.mjs (or directly in
-- the Neon SQL console); there is no billing integration yet.
create table if not exists subscribers (
  email text primary key,
  plan text not null default 'free',
  updated_at timestamptz not null default now()
);

-- Monitoring waitlist: people who asked to be told when paid monitoring opens.
-- One row per address; re-submitting updates their plan choice instead of
-- piling up duplicates.
create table if not exists monitoring_waitlist (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  domain text not null,
  email text not null unique,
  plan text not null default 'not-sure',
  billing text not null default 'monthly',
  ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists monitoring_waitlist_created_idx on monitoring_waitlist (created_at desc);

-- Anonymous real-user Web Vitals samples (no cookies, addresses or ids).
create table if not exists vitals (
  id bigserial primary key,
  name text not null,
  value double precision not null,
  path text,
  viewport text,
  created_at timestamptz not null default now()
);

create index if not exists vitals_name_created_idx on vitals (name, created_at desc);
