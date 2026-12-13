import { afterEach, describe, expect, it } from "vitest";
import { isAdmin } from "../api/_lib/adminAuth.js";

const env = { ...process.env };

afterEach(() => {
  if (env.ADMIN_SECRET === undefined) delete process.env.ADMIN_SECRET;
  else process.env.ADMIN_SECRET = env.ADMIN_SECRET;
});

function req(headers = {}) {
  return { headers };
}

describe("isAdmin", () => {
  it("is off when no secret is configured", () => {
    delete process.env.ADMIN_SECRET;
    expect(isAdmin(req({ "x-admin-secret": "anything" }))).toBe(false);
  });

  it("accepts the configured secret", () => {
    process.env.ADMIN_SECRET = "correct horse battery staple";
    expect(isAdmin(req({ "x-admin-secret": "correct horse battery staple" }))).toBe(true);
  });

  it("rejects a wrong secret of the same length", () => {
    process.env.ADMIN_SECRET = "correct horse battery staple";
    expect(isAdmin(req({ "x-admin-secret": "correct horse battery stapl3" }))).toBe(false);
  });

  it("rejects a wrong secret of a different length", () => {
    process.env.ADMIN_SECRET = "correct horse battery staple";
    expect(isAdmin(req({ "x-admin-secret": "short" }))).toBe(false);
  });

  it("rejects a missing or non-string header", () => {
    process.env.ADMIN_SECRET = "s3cret";
    expect(isAdmin(req({}))).toBe(false);
    expect(isAdmin(req({ "x-admin-secret": 42 }))).toBe(false);
    expect(isAdmin(null)).toBe(false);
  });
});
