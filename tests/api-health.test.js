import { afterEach, describe, expect, it } from "vitest";
import healthHandler from "../api/health.js";

const env = { ...process.env };
const KEYS = ["BREVO_API_KEY", "RESEND_API_KEY", "LEADS_EMAIL", "VERIFY_SECRET", "VERCEL_GIT_COMMIT_SHA"];

afterEach(() => {
  for (const key of KEYS) {
    if (env[key] === undefined) delete process.env[key];
    else process.env[key] = env[key];
  }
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

describe("GET /api/health", () => {
  it("reports configuration as booleans and never leaks secrets", () => {
    process.env.BREVO_API_KEY = "secret-brevo-key";
    process.env.LEADS_EMAIL = "owner@example.com";
    delete process.env.RESEND_API_KEY;
    delete process.env.VERCEL_GIT_COMMIT_SHA;
    process.env.VERIFY_SECRET = "super-secret";

    const res = mockRes();
    healthHandler({ method: "GET", headers: {} }, res);

    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body).toEqual({
      ok: true,
      mail: { brevo: true, resend: false, leadsEmail: true },
      verifySecret: true,
      commit: null,
    });
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("secret-brevo-key");
    expect(serialized).not.toContain("super-secret");
  });

  it("reports missing configuration honestly", () => {
    delete process.env.BREVO_API_KEY;
    delete process.env.RESEND_API_KEY;
    delete process.env.LEADS_EMAIL;
    delete process.env.VERIFY_SECRET;
    delete process.env.VERCEL_GIT_COMMIT_SHA;

    const res = mockRes();
    healthHandler({ method: "GET", headers: {} }, res);

    expect(res.body.mail).toEqual({ brevo: false, resend: false, leadsEmail: false });
    expect(res.body.verifySecret).toBe(false);
  });
});
