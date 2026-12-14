import { describe, expect, it } from "vitest";
import { bumpWeeklyWindow } from "../api/_lib/deepQuota.js";
import { WEEK_MS } from "../api/_lib/plans.js";

describe("bumpWeeklyWindow", () => {
  it("allows exactly max scans and blocks the next one", () => {
    const buckets = new Map();
    const now = 1_000_000;
    expect(bumpWeeklyWindow(buckets, "k", 2, now)).toMatchObject({ blocked: false, count: 1 });
    expect(bumpWeeklyWindow(buckets, "k", 2, now + 1000)).toMatchObject({ blocked: false, count: 2 });
    const third = bumpWeeklyWindow(buckets, "k", 2, now + 2000);
    expect(third.blocked).toBe(true);
    expect(third.count).toBe(3);
    expect(third.retryMins).toBeGreaterThan(0);
  });

  it("resets once the week has passed", () => {
    const buckets = new Map();
    const now = 1_000_000;
    bumpWeeklyWindow(buckets, "k", 1, now);
    expect(bumpWeeklyWindow(buckets, "k", 1, now + 10).blocked).toBe(true);
    const after = bumpWeeklyWindow(buckets, "k", 1, now + WEEK_MS + 1);
    expect(after).toMatchObject({ blocked: false, count: 1 });
  });

  it("keeps separate windows per key", () => {
    const buckets = new Map();
    const now = 1_000_000;
    bumpWeeklyWindow(buckets, "a", 1, now);
    expect(bumpWeeklyWindow(buckets, "b", 1, now).blocked).toBe(false);
    expect(bumpWeeklyWindow(buckets, "a", 1, now).blocked).toBe(true);
  });
});
