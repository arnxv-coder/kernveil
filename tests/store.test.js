import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api/_lib/db.js", () => ({
  hasDb: vi.fn(() => true),
  query: vi.fn(),
}));

vi.mock("../api/_lib/schema.js", () => ({
  ensureStoreSchema: vi.fn(async () => true),
}));

import { query } from "../api/_lib/db.js";
import { getPlan, hitLimit, listScans, saveScan, saveVital, setPlan } from "../api/_lib/store.js";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("hitLimit", () => {
  it("reports the bucket as open while under the max", async () => {
    query.mockResolvedValue([{ count: 2, window_start: new Date() }]);

    const result = await hitLimit("scan:ip:1.2.3.4", 3, 3600_000);

    expect(result).toEqual({ blocked: false, retryMins: 0, count: 2, max: 3 });
    expect(query).toHaveBeenCalledOnce();
    const [sql, params] = query.mock.calls[0];
    // One atomic upsert keeps the counter correct across instances.
    expect(sql).toContain("on conflict (key) do update");
    expect(params).toEqual(["scan:ip:1.2.3.4", 3600]);
  });

  it("blocks once the max is exceeded and reports the retry window", async () => {
    query.mockResolvedValue([{ count: 4, window_start: new Date(Date.now() - 30 * 60_000) }]);

    const result = await hitLimit("scan:ip:1.2.3.4", 3, 3600_000);

    expect(result.blocked).toBe(true);
    expect(result.retryMins).toBeGreaterThanOrEqual(1);
    expect(result.retryMins).toBeLessThanOrEqual(31);
  });
});

describe("saveScan", () => {
  it("returns the new id", async () => {
    query.mockResolvedValue([{ id: "uuid-1" }]);

    await expect(
      saveScan({ host: "example.com", score: 80, grade: "B", totals: { pass: 8 }, checks: [] })
    ).resolves.toBe("uuid-1");
  });

  it("serializes totals and checks as jsonb parameters", async () => {
    query.mockResolvedValue([{ id: "uuid-2" }]);

    await saveScan({ host: "example.com", score: 80, grade: "B", totals: { pass: 8 }, checks: [{ id: "tls" }] });

    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain("$4::jsonb");
    expect(params[3]).toBe('{"pass":8}');
    expect(params[4]).toBe('[{"id":"tls"}]');
  });
});

describe("listScans", () => {
  it("passes pagination through to Postgres", async () => {
    query.mockResolvedValue([]);

    await listScans(50, 100);

    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain("limit $1 offset $2");
    expect(params).toEqual([50, 100]);
  });

  it("retries transient read failures with backoff", async () => {
    query.mockRejectedValueOnce(new Error("fetch failed: ECONNRESET")).mockResolvedValueOnce([{ host: "example.com" }]);

    await expect(listScans(10, 0)).resolves.toEqual([{ host: "example.com" }]);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("does not retry non-transient read errors", async () => {
    query.mockRejectedValueOnce(new Error('relation "scans" does not exist'));

    await expect(listScans(10, 0)).rejects.toThrow('relation "scans" does not exist');
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("gives up after three transient failures", async () => {
    query.mockRejectedValue(new Error("connection terminated"));

    await expect(listScans(10, 0)).rejects.toThrow("connection terminated");
    expect(query).toHaveBeenCalledTimes(3);
  });
});

describe("saveVital", () => {
  it("stores one anonymous sample", async () => {
    query.mockResolvedValue([]);

    await saveVital({ name: "LCP", value: 1234.5, path: "/scan", vp: "mobile" });

    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain("insert into vitals");
    expect(params).toEqual(["LCP", 1234.5, "/scan", "mobile"]);
  });
});

describe("getPlan", () => {
  it("returns the stored plan for an address", async () => {
    query.mockResolvedValue([{ plan: "premium" }]);

    await expect(getPlan("a@example.com")).resolves.toBe("premium");

    const call = query.mock.calls.find(([sql]) => sql.includes("from subscribers"));
    expect(call).toBeTruthy();

  });

  it("returns null when the address has no plan", async () => {
    query.mockResolvedValue([]);
    await expect(getPlan("b@example.com")).resolves.toBeNull();
  });
});

describe("setPlan", () => {
  it("upserts the plan for an address", async () => {
    query.mockResolvedValue([{ email: "a@example.com", plan: "elite" }]);

    await expect(setPlan("a@example.com", "elite")).resolves.toEqual({ email: "a@example.com", plan: "elite" });

    const call = query.mock.calls.find(([sql]) => sql.includes("insert into subscribers"));
    expect(call).toBeTruthy();
    expect(call[0]).toContain("on conflict (email) do update");
    expect(call[1]).toEqual(["a@example.com", "elite"]);
  });
});
