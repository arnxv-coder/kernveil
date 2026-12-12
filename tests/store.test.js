import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api/lib/db.js", () => ({
  hasDb: vi.fn(() => true),
  query: vi.fn(),
}));

import { query } from "../api/lib/db.js";
import { hitLimit, saveScan } from "../api/lib/store.js";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("hitLimit", () => {
  it("reports the bucket as open while under the max", async () => {
    query.mockResolvedValue([{ count: 2, window_start: new Date() }]);

    const result = await hitLimit("scan:ip:1.2.3.4", 3, 3600_000);

    expect(result).toEqual({ blocked: false, retryMins: 0 });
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
