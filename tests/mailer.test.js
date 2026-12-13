import { afterEach, describe, expect, it } from "vitest";
import { canReachVisitors, providerStatus } from "../api/_lib/mailer.js";

const KEYS = ["BREVO_API_KEY", "RESEND_API_KEY", "LEADS_EMAIL"];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

function clear() {
  for (const k of KEYS) delete process.env[k];
}

describe("canReachVisitors", () => {
  it("is false when no provider is configured", () => {
    clear();
    expect(canReachVisitors()).toBe(false);
  });

  it("is true with Brevo", () => {
    clear();
    process.env.BREVO_API_KEY = "x";
    expect(canReachVisitors()).toBe(true);
  });

  it("is true with Resend", () => {
    clear();
    process.env.RESEND_API_KEY = "x";
    expect(canReachVisitors()).toBe(true);
  });
});

describe("providerStatus", () => {
  it("reports booleans only, never the keys", () => {
    clear();
    process.env.BREVO_API_KEY = "secret-value";
    const status = providerStatus();
    expect(status).toEqual({ brevo: true, resend: false, leadsEmail: false });
    expect(JSON.stringify(status)).not.toContain("secret-value");
  });
});
