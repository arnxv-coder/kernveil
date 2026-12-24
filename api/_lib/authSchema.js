/* ============================================================
   kernscan - account schema guard
   Account actions call this once per function instance so a database
   that was never migrated (or predates password sign-in) still works:
   the tables are created if missing and the password columns are added
   if absent. Every statement is idempotent and matches db/schema.sql.
   ============================================================ */

import { query } from "./db.js";

let ready = null;

export function ensureAuthSchema() {
  if (!ready) {
    ready = (async () => {
      await query(
        `create table if not exists users (
           id uuid primary key default gen_random_uuid(),
           email text not null unique,
           name text,
           password_hash text,
           created_at timestamptz not null default now(),
           last_seen_at timestamptz not null default now()
         )`,
      );
      await query("alter table users add column if not exists name text");
      await query("alter table users add column if not exists password_hash text");
      await query(
        `create table if not exists sessions (
           token_hash text primary key,
           user_id uuid not null references users(id) on delete cascade,
           created_at timestamptz not null default now(),
           expires_at timestamptz not null
         )`,
      );
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}
