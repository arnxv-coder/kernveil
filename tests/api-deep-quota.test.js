import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The deep-scan quota is checked before the scan itself, so the scan engine
// is stubbed here: these tests only care about the weekly meter.
vi.mock("../api/_lib/scanCore.js", () => ({
  scanHost: vi.fn(async () => ({
    host: "example.com",
    dnsOk: true,
    checks: [],
    score: 90,
    grade: "A",
    totals: { pass: 1, warn: 0, fail: 0 },
  })),
  toPreview: vi.fn((r) => ({
    host: r.host,
    resolvable: true,
    score: r.score,
    grade: r.grade,
    totals: r.totals,
    issues: 0,
  })),
}));

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    },
  };
}

function req({ body = {}, headers = {} } = {}) {
  return { method: "POST", body, headers };
}

let scanHandler;
let savedDb;
let savedPostgres;

beforeEach(async () => {
  vi.resetModules();
  savedDb = process.env.DATABASE_URL;
  savedPostgres = process.env.POSTGRES_URL;
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  scanHandler = (await import("../api/scan.js")).default;
});

afterEach(() => {
  if (savedDb === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = savedDb;
  if (savedPostgres === undefined) delete process.env.POSTGRES_URL;
  else process.env.POSTGRES_URL = savedPostgres;
});

describe("deep-scan weekly quota", () => {
  it("allows 2 deep scans on the free plan, then answers 429 DEEP_QUOTA", async () => {
    const headers = { "x-forwarded-for": "203.0.113.7" };

    const first = mockRes();
    await scanHandler(req({ body: { host: "example.com", depth: "deep" }, headers }), first);
    expect(first.statusCode).toBe(200);
    expect(first.body.quota).toMatchObject({ plan: "free", planName: "Free", limit: 2, used: 1, remaining: 1 });

    const second = mockRes();
    await scanHandler(req({ body: { host: "example.com", depth: "deep" }, headers }), second);
    expect(second.statusCode).toBe(200);
    expect(second.body.quota.remaining).toBe(0);

    const third = mockRes();
    await scanHandler(req({ body: { host: "example.com", depth: "deep" }, headers }), third);
    expect(third.statusCode).toBe(429);
    expect(third.body.code).toBe("DEEP_QUOTA");
    expect(third.body.quota.remaining).toBe(0);
  });

  it("does not meter standard scans", async () => {
    const headers = { "x-forwarded-for": "203.0.113.8" };
    for (let i = 0; i < 3; i++) {
      const res = mockRes();
      await scanHandler(req({ body: { host: "example.com" }, headers }), res);
      expect(res.statusCode).toBe(200);
      expect(res.body.quota).toBeUndefined();
    }
  });

  it("keeps separate weekly windows per network", async () => {
    const run = async (ip) => {
      const res = mockRes();
      await scanHandler(req({ body: { host: "example.com", depth: "deep" }, headers: { "x-forwarded-for": ip } }), res);
      return res.body.quota;
    };
    expect((await run("203.0.113.9")).remaining).toBe(1);
    expect((await run("203.0.113.9")).remaining).toBe(0);
    expect((await run("203.0.113.10")).remaining).toBe(1);
  });
});
