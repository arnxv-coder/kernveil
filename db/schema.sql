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

-- Accounts: one row per verified email. Sign-in is passwordless (an emailed
-- one-time code); the row is created the first time an address verifies.
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

-- Browser sessions. Only the SHA-256 hash of the cookie token is stored, so
-- a leaked database dump cannot be replayed as a login.
create table if not exists sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists sessions_user_idx on sessions (user_id);
create index if not exists sessions_expires_idx on sessions (expires_at);

-- Accounts. A row is created the first time an address proves itself with a
-- one-time code; there are no passwords. Plan and scan history stay in
-- subscribers and leads/scans (joined by email).
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

-- Browser sessions. Only the SHA-256 hash of the cookie token is stored, so
-- a dump of this table cannot be replayed as a login.
create table if not exists sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists sessions_user_idx on sessions (user_id);
create index if not exists sessions_expires_idx on sessions (expires_at);

-- Accounts. Sign-in is passwordless (one-time code), so the address is the
-- whole identity and there is no password column to leak.
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

-- Browser sessions. Only the SHA-256 hash of the cookie token is stored, so
-- the table cannot be replayed as logins if it leaks.
create table if not exists sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists sessions_user_idx on sessions (user_id);
create index if not exists sessions_expires_idx on sessions (expires_at);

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

-- Accounts. No passwords: a user proves an address with a one-time code,
-- and sessions remember the browser afterwards (only the token hash is kept).
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create table if not exists sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists sessions_user_idx on sessions (user_id);
create index if not exists sessions_expires_idx on sessions (expires_at);
