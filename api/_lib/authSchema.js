/* ============================================================
   Kernveil - account schema guard
   Accounts predate password sign-in, so databases created from the
   old schema have no `name` / `password_hash` columns yet. Account
   actions call this once per function instance; the ALTERs are
   idempotent and match db/schema.sql for fresh installs.
   ============================================================ */

import { query } from "./db.js";

let ready = null;

export function ensureAuthSchema() {
  if (!ready) {
    ready = (async () => {
      await query("alter table users add column if not exists name text");
      await query("alter table users add column if not exists password_hash text");
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}
