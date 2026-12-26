import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api/_lib/db.js", () => ({
  hasDb: vi.fn(() => true),
  query: vi.fn(async () => []),
}));

import { hasDb, query } from "../api/_lib/db.js";
import {
  STORE_SCHEMA_STATEMENTS,
  ensureStoreSchema,
  resetStoreSchemaForTests,
} from "../api/_lib/schema.js";

beforeEach(() => {
  vi.clearAllMocks();
  hasDb.mockReturnValue(true);
  query.mockResolvedValue([]);
  resetStoreSchemaForTests();
});

describe("ensureStoreSchema", () => {
  it("covers every store table, the columns added later, and useful indexes", () => {
    const all = STORE_SCHEMA_STATEMENTS.join("\n");
    for (const table of ["scans", "leads", "rate_limits", "subscribers", "vitals", "schema_migrations"]) {
      expect(all).toMatch(new RegExp(`create table if not exists ${table}\\b`));
    }
    for (const column of ["scan_id", "ref", "created_at"]) {
      expect(all).toMatch(new RegExp(`alter table leads add column if not exists ${column}\\b`));
    }
    expect(all).toContain("alter table scans add column if not exists grade text");
    expect(all).toContain("leads_scan_idx");
    expect(all).toContain("leads_email_lower_idx");
    expect(all).toContain("insert into schema_migrations (version)");
    // Leads reference scans, so scans must be created first.
    expect(all.indexOf("create table if not exists scans")).toBeLessThan(all.indexOf("create table if not exists leads"));
  });

  it("runs each idempotent statement once per warm instance", async () => {
    await expect(ensureStoreSchema()).resolves.toBe(true);
    expect(query).toHaveBeenCalledTimes(STORE_SCHEMA_STATEMENTS.length);
    await expect(ensureStoreSchema()).resolves.toBe(true);
    expect(query).toHaveBeenCalledTimes(STORE_SCHEMA_STATEMENTS.length);
  });

  it("retries after a failed pass instead of caching the failure", async () => {
    query.mockRejectedValueOnce(new Error("temporarily unavailable"));
    await expect(ensureStoreSchema()).rejects.toThrow("temporarily unavailable");
    await expect(ensureStoreSchema()).resolves.toBe(true);
    expect(query).toHaveBeenCalledTimes(STORE_SCHEMA_STATEMENTS.length + 1);
  });

  it("does nothing without a database", async () => {
    hasDb.mockReturnValue(false);
    await expect(ensureStoreSchema()).resolves.toBe(false);
    expect(query).not.toHaveBeenCalled();
  });
});
