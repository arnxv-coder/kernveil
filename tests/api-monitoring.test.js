import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api/_lib/db.js", () => ({
  hasDb: vi.fn(() => false),
  query: vi.fn(),
}));

import { hasDb, query } from "../api/_lib/db.js";
import handler from "../api/monitoring.js";

function mockRes() {
  const res = {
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
  return res;
}

function req({ method = "POST", body = {}, headers = {} } = {}) {
  return { method, body, headers };
}

const valid = {
  name: "Arnav",
  domain: "kernveil.vercel.app",
  email: "founder@example.com",
  plan: "elite",
  billing: "annual",
};

beforeEach(() => {
  vi.clearAllMocks();
  hasDb.mockReturnValue(false);
  query.mockReset();
});

describe("POST /api/monitoring", () => {
  it("rejects non-POST methods", async () => {
    const res = mockRes();
    await handler(req({ method: "GET" }), res);
    expect(res.statusCode).toBe(405);
    expect(res.headers.allow).toBe("POST");
  });

  it("rejects a filled honeypot", async () => {
    const res = mockRes();
    await handler(req({ body: { ...valid, website: "spam.example" } }), res);
    expect(res.statusCode).toBe(400);
  });

  it("requires a name", async () => {
    const res = mockRes();
    await handler(req({ body: { ...valid, name: " " } }), res);
    expect(res.statusCode).toBe(400);
    expect(res.body.field).toBe("name");
  });

  it("rejects a value that is not a domain", async () => {
    const res = mockRes();
    await handler(req({ body: { ...valid, domain: "not a domain" } }), res);
    expect(res.statusCode).toBe(400);
    expect(res.body.field).toBe("domain");
  });

  it("normalizes scheme, www and path before validating", async () => {
    hasDb.mockReturnValue(true);
    query.mockImplementation(async (sql) =>
      sql.includes("rate_limits") ? [{ count: 1, window_start: new Date() }] : [{ id: "uuid-1" }]
    );
    const res = mockRes();
    await handler(req({ body: { ...valid, domain: "https://www.Kernveil.example/path?q=1" } }), res);
    expect(res.statusCode).toBe(201);
    const insert = query.mock.calls.find(([sql]) => sql.includes("monitoring_waitlist"));
    expect(insert[1][1]).toBe("kernveil.example");
  });

  it("rejects a malformed email", async () => {
    const res = mockRes();
    await handler(req({ body: { ...valid, email: "nope" } }), res);
    expect(res.statusCode).toBe(400);
    expect(res.body.field).toBe("email");
  });

  it("returns NO_DB when no database is configured", async () => {
    const res = mockRes();
    await handler(req({ body: valid }), res);
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe("NO_DB");
  });

  it("stores the entry and returns 201", async () => {
    hasDb.mockReturnValue(true);
    query.mockImplementation(async (sql) =>
      sql.includes("rate_limits") ? [{ count: 1, window_start: new Date() }] : [{ id: "uuid-1" }]
    );
    const res = mockRes();
    await handler(req({ body: valid, headers: { "x-forwarded-for": "10.0.0.1" } }), res);
    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({ ok: true });
    const insert = query.mock.calls.find(([sql]) => sql.includes("monitoring_waitlist"));
    expect(insert[0]).toContain("on conflict (email) do update");
    expect(insert[1]).toEqual(["Arnav", "kernveil.vercel.app", "founder@example.com", "elite", "annual", null]);
  });

  it("falls back to not-sure/monthly for unknown plan values", async () => {
    hasDb.mockReturnValue(true);
    query.mockImplementation(async (sql) =>
      sql.includes("rate_limits") ? [{ count: 1, window_start: new Date() }] : [{ id: "uuid-1" }]
    );
    const res = mockRes();
    await handler(
      req({ body: { ...valid, plan: "diamond", billing: "weekly" }, headers: { "x-forwarded-for": "10.0.0.2" } }),
      res
    );
    expect(res.statusCode).toBe(201);
    const insert = query.mock.calls.find(([sql]) => sql.includes("monitoring_waitlist"));
    expect(insert[1][3]).toBe("not-sure");
    expect(insert[1][4]).toBe("monthly");
  });

  it("returns 503 when the insert fails", async () => {
    hasDb.mockReturnValue(true);
    query.mockImplementation(async (sql) => {
      if (sql.includes("rate_limits")) return [{ count: 1, window_start: new Date() }];
      throw new Error("connection lost");
    });
    const res = mockRes();
    await handler(req({ body: valid, headers: { "x-forwarded-for": "10.0.0.3" } }), res);
    expect(res.statusCode).toBe(503);
  });

  it("rate limits requests per network when the shared limiter is down", async () => {
    hasDb.mockReturnValue(true);
    query.mockImplementation(async (sql) => {
      if (sql.includes("rate_limits")) throw new Error("db down");
      return [{ id: "uuid-1" }];
    });
    const codes = [];
    for (let i = 0; i < 6; i++) {
      const res = mockRes();
      await handler(req({ body: valid, headers: { "x-forwarded-for": "10.7.7.7" } }), res);
      codes.push(res.statusCode);
    }
    // The in-memory fallback still caps the burst at five per hour.
    expect(codes.slice(0, 5)).toEqual([201, 201, 201, 201, 201]);
    expect(codes[5]).toBe(429);
  });
});
