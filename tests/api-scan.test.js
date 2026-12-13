import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { issueToken } from "../api/_lib/verifyToken.js";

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

let scanHandler;

beforeEach(async () => {
  vi.resetModules();
  scanHandler = (await import("../api/scan.js")).default;
  delete process.env.BREVO_API_KEY;
  delete process.env.RESEND_API_KEY;
  delete process.env.LEADS_EMAIL;
  globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, text: async () => "" }));
});

afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.BREVO_API_KEY;
  delete process.env.RESEND_API_KEY;
  delete process.env.LEADS_EMAIL;
});

describe("POST /api/scan", () => {
  it("rejects non-POST methods", async () => {
    const res = mockRes();
    await scanHandler(req({ method: "GET" }), res);
    expect(res.statusCode).toBe(405);
  });

  it("rejects a malformed body", async () => {
    const res = mockRes();
    await scanHandler(req({ body: "{not json" }), res);
    expect(res.statusCode).toBe(400);
  });

  it("rejects a filled honeypot field", async () => {
    const res = mockRes();
    await scanHandler(req({ body: { host: "example.com", website: "http://spam.example" } }), res);
    expect(res.statusCode).toBe(400);
  });

  it("rejects an invalid host as a user error, not a server error", async () => {
    const res = mockRes();
    await scanHandler(req({ body: { host: "not a domain" } }), res);
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/domain/i);
  });

  it("requires a code when an email is supplied", async () => {
    const res = mockRes();
    await scanHandler(req({ body: { host: "example.com", email: "a@example.com" } }), res);
    expect(res.statusCode).toBe(401);
    expect(res.body.needsCode).toBe(true);
  });

  it("rejects a wrong code and re-issues the attempt-counting cookie", async () => {
    const token = issueToken("123456", "a@example.com");
    const res = mockRes();
    await scanHandler(
      req({
        body: { host: "example.com", email: "a@example.com", code: "000000" },
        headers: { cookie: `kv_token=${token}` },
      }),
      res
    );
    expect(res.statusCode).toBe(401);
    expect(res.body.field).toBe("code");
    // Regression: without forwarding the re-signed token the 5-attempt
    // limit would never be enforced.
    expect(res.headers["set-cookie"]).toContain("kv_token=");
    expect(res.headers["set-cookie"]).toContain("Max-Age=600");
  });

  it("rate limits scans per network", async () => {
    const headers = { "x-forwarded-for": "10.1.1.1" };
    let last;
    for (let i = 0; i < 31; i++) {
      last = mockRes();
      await scanHandler(req({ body: { host: "not a domain" }, headers }), last);
    }
    // First 30 pass the limiter (and fail host validation); the 31st is 429.
    expect(last.statusCode).toBe(429);
  });
});
