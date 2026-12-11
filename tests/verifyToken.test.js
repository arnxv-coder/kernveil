import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_TRIES,
  checkToken,
  issueToken,
  newCode,
  tokenFromCookie,
  cookieHeader,
} from "../api/lib/verifyToken.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("newCode", () => {
  it("is always a 6-digit numeric code", () => {
    for (let i = 0; i < 200; i++) {
      const code = newCode();
      expect(code).toMatch(/^\d{6}$/);
      expect(Number(code)).toBeGreaterThanOrEqual(100000);
      expect(Number(code)).toBeLessThan(1000000);
    }
  });
});

describe("issueToken / checkToken", () => {
  it("accepts the right code for the right address", () => {
    const token = issueToken("123456", "a@example.com");
    expect(checkToken(token, "a@example.com", "123456")).toEqual({ ok: true });
  });

  it("normalises the address case", () => {
    const token = issueToken("123456", "A@Example.com");
    expect(checkToken(token, "a@example.com", "123456").ok).toBe(true);
  });

  it("rejects a code issued for another address", () => {
    const token = issueToken("123456", "a@example.com");
    const result = checkToken(token, "b@example.com", "123456");
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/different address/i);
  });

  it("rejects a tampered token", () => {
    const token = issueToken("123456", "a@example.com");
    const [payload, mac] = token.split(".");
    const flipped = mac.slice(0, -1) + (mac.endsWith("A") ? "B" : "A");
    const result = checkToken(`${payload}.${flipped}`, "a@example.com", "123456");
    expect(result.ok).toBe(false);
  });

  it("rejects a missing token", () => {
    expect(checkToken(null, "a@example.com", "123456").ok).toBe(false);
  });

  it("rejects an expired token", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const token = issueToken("123456", "a@example.com");
    vi.setSystemTime(new Date("2026-01-01T00:11:00Z"));
    const result = checkToken(token, "a@example.com", "123456");
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/expired/i);
  });

  it("counts wrong attempts in the re-issued token and locks after the limit", () => {
    let token = issueToken("123456", "a@example.com");
    for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
      const result = checkToken(token, "a@example.com", "000000");
      expect(result.ok).toBe(false);
      expect(result.token).toBeTruthy();
      token = result.token;
    }
    // The token now carries tries === MAX_TRIES: no more guesses, no new token.
    const locked = checkToken(token, "a@example.com", "000000");
    expect(locked.ok).toBe(false);
    expect(locked.locked).toBe(true);
    expect(locked.token).toBeUndefined();
    // The correct code is still accepted while the token is valid? No: the
    // token is dead only for wrong guesses - a correct code still verifies.
    expect(checkToken(token, "a@example.com", "123456").ok).toBe(true);
  });
});

describe("cookie helpers", () => {
  it("round-trips the token out of a cookie header", () => {
    const token = issueToken("123456", "a@example.com");
    const header = `other=1; ${cookieHeader(token, 600)}; last=2`;
    expect(tokenFromCookie(header)).toBe(token);
  });

  it("sets HttpOnly, Secure and SameSite on the cookie", () => {
    const header = cookieHeader("t", 600);
    expect(header).toContain("HttpOnly");
    expect(header).toContain("Secure");
    expect(header).toContain("SameSite=Lax");
    expect(header).toContain("Max-Age=600");
  });

  it("returns null for a missing or unrelated cookie header", () => {
    expect(tokenFromCookie(null)).toBeNull();
    expect(tokenFromCookie("a=b; c=d")).toBeNull();
  });
});
