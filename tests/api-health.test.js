import { afterEach, describe, expect, it, vi } from "vitest";
import healthHandler from "../api/health.js";

const env = { ...process.env };
const KEYS = ["BREVO_API_KEY", "BREVO_FROM", "RESEND_API_KEY", "LEADS_EMAIL", "VERIFY_SECRET", "VERCEL_GIT_COMMIT_SHA"];

afterEach(() => {
  for (const key of KEYS) {
    if (env[key] === undefined) delete process.env[key];
    else process.env[key] = env[key];
  }
  vi.unstubAllGlobals();
});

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

function stubBrevo(response) {
  vi.stubGlobal("fetch", vi.fn(async () => response));
}

describe("GET /api/health", () => {
  it("reports configuration as booleans and never leaks secrets", async () => {
    process.env.BREVO_API_KEY = "secret-brevo-key";
    process.env.BREVO_FROM = "kernscan <scan@example.com>";
    process.env.LEADS_EMAIL = "owner@example.com";
    delete process.env.RESEND_API_KEY;
    delete process.env.VERCEL_GIT_COMMIT_SHA;
    process.env.VERIFY_SECRET = "super-secret";
    stubBrevo({ ok: true, json: async () => ({ senders: [{ email: "scan@example.com" }] }) });

    const res = mockRes();
    await healthHandler({ method: "GET", headers: {} }, res);

    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body).toMatchObject({
      ok: true,
      mail: {
        brevo: true,
        resend: false,
        leadsEmail: true,
        keyValid: true,
        senderConfigured: true,
        senderVerified: true,
      },
      verifySecret: true,
      commit: null,
      latency24h: null,
    });
    expect(res.body.latency).toEqual(expect.any(Object));
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("secret-brevo-key");
    expect(serialized).not.toContain("super-secret");
    expect(serialized).not.toContain("scan@example.com");
  });

  it("reports missing configuration honestly", async () => {
    delete process.env.BREVO_API_KEY;
    delete process.env.BREVO_FROM;
    delete process.env.RESEND_API_KEY;
    delete process.env.LEADS_EMAIL;
    delete process.env.VERIFY_SECRET;
    delete process.env.VERCEL_GIT_COMMIT_SHA;

    const res = mockRes();
    await healthHandler({ method: "GET", headers: {} }, res);

    expect(res.body.mail).toEqual({
      brevo: false,
      resend: false,
      leadsEmail: false,
      keyValid: null,
      senderConfigured: false,
      senderVerified: null,
    });
    expect(res.body.verifySecret).toBe(false);
  });

  it("flags a sender Brevo does not know", async () => {
    process.env.BREVO_API_KEY = "secret-brevo-key";
    process.env.BREVO_FROM = "kernscan <scan@example.com>";
    stubBrevo({ ok: true, json: async () => ({ senders: [{ email: "someone-else@example.com" }] }) });

    const res = mockRes();
    await healthHandler({ method: "GET", headers: {} }, res);

    expect(res.body.mail.senderConfigured).toBe(true);
    expect(res.body.mail.senderVerified).toBe(false);
    expect(res.body.mail.keyValid).toBe(true);
  });

  it("flags a key Brevo rejects", async () => {
    process.env.BREVO_API_KEY = "bad-key";
    process.env.BREVO_FROM = "kernscan <scan@example.com>";
    stubBrevo({ ok: false, status: 401 });

    const res = mockRes();
    await healthHandler({ method: "GET", headers: {} }, res);

    expect(res.body.mail.keyValid).toBe(false);
    expect(res.body.mail.senderVerified).toBe(null);
  });

  it("stays honest when Brevo cannot be reached", async () => {
    process.env.BREVO_API_KEY = "secret-brevo-key";
    process.env.BREVO_FROM = "kernscan <scan@example.com>";
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("network down");
    }));

    const res = mockRes();
    await healthHandler({ method: "GET", headers: {} }, res);

    expect(res.body.mail.keyValid).toBe(null);
    expect(res.body.mail.senderVerified).toBe(null);
  });
});
