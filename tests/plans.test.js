import { describe, expect, it } from "vitest";
import { PLANS, WEEK_MS, deepLimitFor, planFor } from "../api/_lib/plans.js";

describe("plans", () => {
  it("defines the four plans with their weekly deep-scan allowance", () => {
    expect(Object.keys(PLANS)).toEqual(["free", "essential", "premium", "elite"]);
    expect(PLANS.free.deepPerWeek).toBe(2);
    expect(PLANS.essential.deepPerWeek).toBe(7);
    expect(PLANS.premium.deepPerWeek).toBe(25);
    expect(PLANS.elite.deepPerWeek).toBe(50);
  });

  it("prices the paid plans in rupees", () => {
    expect(PLANS.free.priceInr).toBe(0);
    expect(PLANS.essential.priceInr).toBe(299);
    expect(PLANS.premium.priceInr).toBe(399);
    expect(PLANS.elite.priceInr).toBe(499);
  });

  it("falls back to free for unknown or missing plan ids", () => {
    expect(planFor("premium")).toBe("premium");
    expect(planFor("gold")).toBe("free");
    expect(planFor(undefined)).toBe("free");
    expect(planFor(null)).toBe("free");
    expect(deepLimitFor("nope")).toBe(2);
  });

  it("uses a one-week window", () => {
    expect(WEEK_MS).toBe(7 * 24 * 60 * 60 * 1000);
  });
});
