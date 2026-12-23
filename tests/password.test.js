import { describe, expect, it } from "vitest";
import {
  hashPassword,
  verifyPassword,
  validatePassword,
  burnPasswordCheck,
} from "../api/_lib/password.js";

describe("validatePassword", () => {
  it("accepts a reasonable password", () => {
    expect(validatePassword("correct-horse-1").ok).toBe(true);
  });

  it("requires a string of at least 8 characters", () => {
    expect(validatePassword("").ok).toBe(false);
    expect(validatePassword("abc123").ok).toBe(false);
  });

  it("requires both a letter and a number", () => {
    expect(validatePassword("onlyletters").ok).toBe(false);
    expect(validatePassword("1234567890").ok).toBe(false);
  });

  it("refuses common passwords and the email's local part", () => {
    expect(validatePassword("password123").ok).toBe(false);
    expect(validatePassword("ada.lovelace1", "ada.lovelace@example.com").ok).toBe(false);
  });

  it("caps length at 128", () => {
    expect(validatePassword("a1" + "x".repeat(127)).ok).toBe(false);
  });
});

describe("hashPassword / verifyPassword", () => {
  it("round-trips and stores a salted scrypt hash, never the password", async () => {
    const hash = await hashPassword("correct-horse-1");
    expect(hash).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(hash).not.toContain("correct-horse-1");
    expect(await verifyPassword("correct-horse-1", hash)).toBe(true);
    expect(await verifyPassword("wrong-horse-1", hash)).toBe(false);
    const again = await hashPassword("correct-horse-1");
    expect(again).not.toBe(hash);
  });

  it("returns false for missing or malformed stored values", async () => {
    expect(await verifyPassword("x", null)).toBe(false);
    expect(await verifyPassword("x", "plain-text")).toBe(false);
    expect(await verifyPassword("x", "scrypt$bad$8$1$c2FsdA$aGFzaA")).toBe(false);
  });

  it("burnPasswordCheck resolves without leaking", async () => {
    await expect(burnPasswordCheck("anything-1")).resolves.toBeUndefined();
  });
});
