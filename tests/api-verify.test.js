import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The mailer talks to Brevo/Resend over fetch; stub fetch instead of the
// module so the real send() path (provider choice, error handling) is tested.
const realFetch = globalThis.fetch;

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

let verifyHandler;

beforeEach(async () => {
  vi.resetModules();
  // Rate-limit maps live at module scope: a fresh import per test resets them.
  verifyHandler = (await import("../api/verify.js")).default;
  delete process.env.BREVO_API_KEY;
  delete process.env.RESEND_API_KEY;
  globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, text: async () => "" }));
});

afterEach(() => {
  vi.useRealTimers();
  globalThis.fetch = realFetch;
  delete process.env.BREVO_API_KEY;
  delete process.env.RESEND_API_KEY;
});

describe("POST /api/verify", () => {
  it("rejects non-POST methods", async () => {
    const res = mockRes();
    await verifyHandler(req({ method: "GET" }), res);
    expect(res.statusCode).toBe(405);
    expect(res.headers.allow).toBe("POST");
  });

  it("rejects a malformed address", async () => {
    const res = mockRes();
    await verifyHandler(req({ body: { email: "nope" } }), res);
    expect(res.statusCode).toBe(400);
    expect(res.body.field).toBe("email");
  });

  it("rejects a disposable inbox", async () => {
    const res = mockRes();
    await verifyHandler(req({ body: { email: "x@mailinator.com" } }), res);
    expect(res.statusCode).toBe(400);
  });

  it("returns NO_PROVIDER when no mail provider is configured", async () => {
    const res = mockRes();
    await verifyHandler(req({ body: { email: "a@example.com" } }), res);
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe("NO_PROVIDER");
  });

  it("sends a code and sets the signed HttpOnly cookie", async () => {
    process.env.BREVO_API_KEY = "test-key";
    const res = mockRes();
    await verifyHandler(req({ body: { email: "a@example.com" } }), res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ sent: true, email: "a@example.com" });
    expect(res.headers["set-cookie"]).toContain("kv_token=");
    expect(res.headers["set-cookie"]).toContain("HttpOnly");
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it("reports SEND_FAILED when the provider rejects the message", async () => {
    process.env.BREVO_API_KEY = "test-key";
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      status: 401,
      text: async () => "unauthorized",
    }));
    const res = mockRes();
    await verifyHandler(req({ body: { email: "a@example.com" } }), res);
    expect(res.statusCode).toBe(502);
    expect(res.body.code).toBe("SEND_FAILED");
  });

  it("rate limits sends per address", async () => {
    process.env.BREVO_API_KEY = "test-key";
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const codes = [];
    for (let i = 0; i < 4; i++) {
      const res = mockRes();
      await verifyHandler(
        req({ body: { email: "dup@example.com" }, headers: { "x-forwarded-for": `10.0.0.${i}` } }),
        res
      );
      codes.push(res.statusCode);
      // Step past the one-minute resend cooldown but stay inside the hour.
      vi.setSystemTime(Date.now() + 61_000);
    }
    expect(codes.slice(0, 3)).toEqual([200, 200, 200]);
    expect(codes[3]).toBe(429);
  });

  it("refuses a second code to the same address within a minute", async () => {
    process.env.BREVO_API_KEY = "test-key";
    const first = mockRes();
    await verifyHandler(
      req({ body: { email: "fast@example.com" }, headers: { "x-forwarded-for": "10.1.1.1" } }),
      first
    );
    expect(first.statusCode).toBe(200);
    const second = mockRes();
    await verifyHandler(
      req({ body: { email: "fast@example.com" }, headers: { "x-forwarded-for": "10.1.1.2" } }),
      second
    );
    expect(second.statusCode).toBe(429);
    expect(second.body.error).toMatch(/just sent/i);
  });

  it("rate limits sends per IP", async () => {
    process.env.BREVO_API_KEY = "test-key";
    const codes = [];
    for (let i = 0; i < 6; i++) {
      const res = mockRes();
      await verifyHandler(
        req({ body: { email: `user${i}@example.com` }, headers: { "x-forwarded-for": "10.9.9.9" } }),
        res
      );
      codes.push(res.statusCode);
    }
    expect(codes.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(codes[5]).toBe(429);
  });
});
