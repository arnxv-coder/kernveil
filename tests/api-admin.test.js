import { afterEach, describe, expect, it } from "vitest";
import adminHandler from "../api/admin.js";

const env = { ...process.env };
const KEYS = ["ADMIN_SECRET", "DATABASE_URL", "POSTGRES_URL"];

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

function call(method, url, headers = {}) {
  const res = mockRes();
  return adminHandler({ method, url, headers }, res).then(() => res);
}

describe("/api/admin", () => {
  it("refuses without the secret", async () => {
    process.env.ADMIN_SECRET = "s3cret";
    const res = await call("GET", "/api/admin");
    expect(res.statusCode).toBe(401);
    expect(res.body.error).toMatch(/secret/i);
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("refuses a wrong secret", async () => {
    process.env.ADMIN_SECRET = "s3cret";
    const res = await call("GET", "/api/admin", { "x-admin-secret": "wrong" });
    expect(res.statusCode).toBe(401);
  });

  it("answers 503 when no database is configured", async () => {
    process.env.ADMIN_SECRET = "s3cret";
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_URL;
    const res = await call("GET", "/api/admin?resource=leads", { "x-admin-secret": "s3cret" });
    expect(res.statusCode).toBe(503);
    expect(res.body.error).toMatch(/database/i);
  });

  it("validates the scan id before touching the database", async () => {
    process.env.ADMIN_SECRET = "s3cret";
    process.env.DATABASE_URL = "postgres://user:pass@example.invalid/db";
    const res = await call("GET", "/api/admin?resource=scan&id=not-a-uuid", { "x-admin-secret": "s3cret" });
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/scan id/i);
  });

  it("rejects unknown resources", async () => {
    process.env.ADMIN_SECRET = "s3cret";
    process.env.DATABASE_URL = "postgres://user:pass@example.invalid/db";
    const res = await call("GET", "/api/admin?resource=nope", { "x-admin-secret": "s3cret" });
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/unknown resource/i);
  });

  it("rejects unsupported methods with an Allow header", async () => {
    process.env.ADMIN_SECRET = "s3cret";
    const res = await call("PUT", "/api/admin", { "x-admin-secret": "s3cret" });
    expect(res.statusCode).toBe(405);
    expect(res.headers.allow).toBe("GET, POST");
  });

  it("rate-limits repeated wrong secrets from one IP", async () => {
    process.env.ADMIN_SECRET = "s3cret";
    const headers = { "x-admin-secret": "wrong", "x-real-ip": "203.0.113.9" };
    let last;
    for (let i = 0; i < 11; i++) last = await call("GET", "/api/admin", headers);
    expect(last.statusCode).toBe(429);
    expect(last.headers["retry-after"]).toBe("60");
  });
});
