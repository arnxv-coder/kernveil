import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api/_lib/session.js", () => ({ sessionUser: vi.fn() }));
vi.mock("../api/_lib/store.js", () => ({ getPlan: vi.fn() }));
vi.mock("../api/_lib/deepQuota.js", () => ({ getDeepUsage: vi.fn(), takeDeepQuota: vi.fn() }));

import quotaHandler from "../api/quota.js";
import { sessionUser } from "../api/_lib/session.js";
import { getPlan } from "../api/_lib/store.js";
import { getDeepUsage, takeDeepQuota } from "../api/_lib/deepQuota.js";

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function call(method, query = "", { body, headers = {} } = {}) {
  const res = mockRes();
  const req = { method, url: `/api/quota${query}`, headers, body };
  return quotaHandler(req, res).then(() => res);
}

const user = { email: "ada@example.com", name: "Ada" };

beforeEach(() => {
  vi.clearAllMocks();
  sessionUser.mockResolvedValue(user);
  getPlan.mockResolvedValue("free");
  getDeepUsage.mockResolvedValue(1);
  takeDeepQuota.mockResolvedValue({ blocked: false, count: 2, retryMins: 0 });
});

describe("GET /api/quota?action=status", () => {
  it("requires a signed-in session", async () => {
    sessionUser.mockResolvedValue(null);
    const res = await call("GET", "?action=status");
    expect(res.statusCode).toBe(401);
    expect(res.body.code).toBe("UNAUTHENTICATED");
  });

  it("returns the plan, weekly limit and read-only usage", async () => {
    const res = await call("GET", "?action=status");
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      ok: true,
      user: { email: "ada@example.com", name: "Ada", plan: "free" },
      limit: 2,
      used: 1,
    });
    expect(getDeepUsage).toHaveBeenCalledWith("codebase:ada@example.com");
    expect(takeDeepQuota).not.toHaveBeenCalled();
  });

  it("uses the paid plan's weekly limit", async () => {
    getPlan.mockResolvedValue("premium");
    getDeepUsage.mockResolvedValue(7);
    const res = await call("GET", "?action=status");
    expect(res.body.limit).toBe(25);
    expect(res.body.used).toBe(7);
    expect(res.body.user.plan).toBe("premium");
  });

  it("never reports usage above the weekly limit after rejected attempts", async () => {
    getDeepUsage.mockResolvedValue(9);
    const res = await call("GET", "?action=status");
    expect(res.body).toMatchObject({ limit: 2, used: 2 });
  });

  it("rejects unknown actions", async () => {
    const res = await call("GET", "?action=reset");
    expect(res.statusCode).toBe(400);
    expect(res.body.code).toBe("UNKNOWN_ACTION");
  });
});

describe("POST /api/quota?action=consume", () => {
  it("takes one codebase scan from the signed-in account", async () => {
    const res = await call("POST", "?action=consume", { body: { kind: "codebase" } });
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, plan: "free", limit: 2, used: 2, retryMins: 0 });
    expect(takeDeepQuota).toHaveBeenCalledWith("codebase:ada@example.com", 2);
  });

  it("returns 429 with retry guidance when the allowance is used up", async () => {
    takeDeepQuota.mockResolvedValue({ blocked: true, count: 3, retryMins: 421 });
    const res = await call("POST", "?action=consume", { body: { kind: "codebase" } });
    expect(res.statusCode).toBe(429);
    expect(res.body).toMatchObject({
      ok: false,
      code: "DEEP_QUOTA",
      plan: "free",
      limit: 2,
      used: 2,
      retryMins: 421,
    });
    expect(res.body.error).toMatch(/421 minutes/);
  });

  it("rejects unsupported kinds before touching quota", async () => {
    for (const body of [{ kind: "website" }, {}, { kind: 7 }, "not json"]) {
      const res = await call("POST", "?action=consume", { body });
      expect(res.statusCode).toBe(400);
    }
    expect(takeDeepQuota).not.toHaveBeenCalled();
  });

  it("blocks cross-origin consume requests", async () => {
    const res = await call("POST", "?action=consume", {
      body: { kind: "codebase" },
      headers: { origin: "https://evil.example", host: "kernscan.in", "x-forwarded-proto": "https" },
    });
    expect(res.statusCode).toBe(403);
    expect(sessionUser).not.toHaveBeenCalled();
    expect(takeDeepQuota).not.toHaveBeenCalled();
  });

  it("allows same-origin consume requests", async () => {
    const res = await call("POST", "?action=consume", {
      body: { kind: "codebase" },
      headers: { origin: "https://kernscan.in", host: "kernscan.in", "x-forwarded-proto": "https" },
    });
    expect(res.statusCode).toBe(200);
  });
});
