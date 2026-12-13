import { describe, expect, it } from "vitest";
import { typoSuggestion, validateEmail } from "../api/_lib/emailGuard.js";

describe("validateEmail", () => {
  it("accepts a normal address and returns it lowercased", () => {
    const result = validateEmail("  Alice@Example.COM ");
    expect(result).toEqual({ ok: true, email: "alice@example.com", domain: "example.com" });
  });

  it("rejects empty input", () => {
    expect(validateEmail("").ok).toBe(false);
    expect(validateEmail(undefined).ok).toBe(false);
  });

  it("rejects malformed addresses", () => {
    for (const bad of ["not-an-email", "a@b", "a@@b.co", "a b@c.co", ".a@b.co", "a..b@c.co"]) {
      expect(validateEmail(bad).ok, bad).toBe(false);
    }
  });

  it("rejects addresses over 254 characters", () => {
    const long = `${"a".repeat(250)}@b.co`;
    expect(validateEmail(long).ok).toBe(false);
  });

  it("rejects disposable inboxes and their subdomains", () => {
    expect(validateEmail("x@mailinator.com").ok).toBe(false);
    expect(validateEmail("x@inbox.mailinator.com").ok).toBe(false);
    expect(validateEmail("x@guerrillamail.net").ok).toBe(false);
  });

  it("allows an ordinary provider", () => {
    expect(validateEmail("someone@gmail.com").ok).toBe(true);
  });
});

describe("typoSuggestion", () => {
  it("suggests the likely provider for a common typo", () => {
    expect(typoSuggestion("gmai.com")).toBe("gmail.com");
    expect(typoSuggestion("hotmai.com")).toBe("hotmail.com");
  });

  it("returns null when the domain looks fine", () => {
    expect(typoSuggestion("example.com")).toBeNull();
  });
});
