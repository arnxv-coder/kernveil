import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../api/_lib/store.js", () => ({ saveVital: vi.fn(async () => null) }));

import vitalsHandler from "../api/vitals.js";
import { saveVital } from "../api/_lib/store.js";

const env = { ...process.env };

afterEach(() => {
  for (const key of ["DATABASE_URL", "POSTGRES_URL"]) {
    if (env[key] === undefined) delete process.env[key];
    else process.env[key] = env[key];
  }
  vi.clearAllMocks();
});

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    end() {
      return this;
    },
  };
}

function call(method, body) {
  const res = mockRes();
  return vitalsHandler({ method, body, headers: {} }, res).then(() => res);
}

describe("/api/vitals", () => {
  it("refuses non-POST methods", async () => {
    const res = await call("GET");
    expect(res.statusCode).toBe(405);
    expect(res.headers.allow).toBe("POST");
  });

  it("ignores malformed payloads with a 204", async () => {
    const res = await call("POST", "not json");
    expect(res.statusCode).toBe(204);
    expect(saveVital).not.toHaveBeenCalled();
  });

  it("ignores unknown metric names", async () => {
    const res = await call("POST", JSON.stringify({ name: "NOPE", value: 12 }));
    expect(res.statusCode).toBe(204);
    expect(saveVital).not.toHaveBeenCalled();
  });

  it("ignores out-of-range values", async () => {
    const res = await call("POST", JSON.stringify({ name: "LCP", value: 9999999 }));
    expect(res.statusCode).toBe(204);
    expect(saveVital).not.toHaveBeenCalled();
  });

  it("accepts a valid sample without a database and stores nothing", async () => {
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_URL;
    const res = await call("POST", JSON.stringify({ name: "LCP", value: 1234.5 }));
    expect(res.statusCode).toBe(204);
    expect(saveVital).not.toHaveBeenCalled();
  });

  it("saves a valid sample when a database is configured", async () => {
    process.env.DATABASE_URL = "postgres://user:pass@example.invalid/db";
    const res = await call(
      "POST",
      JSON.stringify({ name: "LCP", value: 1234.5, path: "/scan", vp: "mobile" })
    );
    expect(res.statusCode).toBe(204);
    expect(saveVital).toHaveBeenCalledWith({ name: "LCP", value: 1234.5, path: "/scan", vp: "mobile" });
  });
});
