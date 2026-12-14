import { describe, expect, it } from "vitest";
import { classifyMx, isBlockedAddress, normalizeHost, parseAllowHeader, parseMx, readCapped, securityTxtLooksValid, toPreview } from "../api/_lib/scanCore.js";

describe("normalizeHost", () => {
  it("normalises URLs to a bare lowercase hostname", () => {
    expect(normalizeHost("https://Example.COM/path?q=1")).toBe("example.com");
    expect(normalizeHost("example.com:8080")).toBe("example.com");
    expect(normalizeHost("  http://user@sub.example.co.uk/x  ")).toBe("sub.example.co.uk");
  });

  it("rejects empty input", () => {
    expect(() => normalizeHost("")).toThrow(/enter a domain/i);
    expect(() => normalizeHost("   ")).toThrow(/enter a domain/i);
  });

  it("rejects non-hostnames", () => {
    expect(() => normalizeHost("localhost")).toThrow();
    expect(() => normalizeHost("not a domain")).toThrow();
    expect(() => normalizeHost("192.168.1.1")).toThrow();
    expect(() => normalizeHost("example.com/path")).not.toThrow();
  });

  it("rejects reserved TLDs that cannot resolve publicly", () => {
    expect(() => normalizeHost("foo.test")).toThrow();
    expect(() => normalizeHost("foo.invalid")).toThrow();
    expect(() => normalizeHost("foo.example")).toThrow();
  });
});

describe("isBlockedAddress", () => {
  const blocked = [
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "::",
    "::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:10.0.0.1",
    "fe80::1",
    "fd00::1",
    "fc00::1",
    "ff02::1",
    "2001:0:4136:e378::1",
    "2002:7f00:1::",
    "2002:a00:1::",
    "64:ff9b::192.0.2.1",
    "64:ff9b::7f00:1",
    "::ffff:0:10.0.0.1",
    "2001:db8::1",
    "3fff::1",
    "100::1",
    "",
  ];

  const allowed = [
    "8.8.8.8",
    "1.1.1.1",
    "93.184.216.34",
    "2606:4700::1111",
    "2a00:1450:4001::1",
    "2002:0808:0808::1", // 6to4 wrapping 8.8.8.8
    "64:ff9b::8.8.8.8",
    "::ffff:0:8.8.8.8", // IPv4-translated wrapping a public address
  ];

  it.each(blocked)("blocks %s", (ip) => {
    expect(isBlockedAddress(ip)).toBe(true);
  });

  it.each(allowed)("allows public address %s", (ip) => {
    expect(isBlockedAddress(ip)).toBe(false);
  });
});

describe("toPreview", () => {
  it("reports an unresolvable host", () => {
    expect(toPreview({ host: "example.com", dnsOk: false })).toEqual({
      host: "example.com",
      depth: "standard",
      resolvable: false,
      score: null,
      grade: null,
      totals: null,
    });
  });

  it("counts issues and hides the full checks", () => {
    const preview = toPreview({
      host: "example.com",
      dnsOk: true,
      score: 72,
      grade: "C",
      totals: { fail: 1, warn: 2, pass: 3, unknown: 1 },
      checks: [
        { status: "fail" },
        { status: "warn" },
        { status: "warn" },
        { status: "pass" },
        { status: "unknown" },
      ],
    });
    expect(preview).toEqual({
      host: "example.com",
      depth: "standard",
      resolvable: true,
      score: 72,
      grade: "C",
      totals: { fail: 1, warn: 2, pass: 3, unknown: 1 },
      issues: 3,
    });
    expect(preview).not.toHaveProperty("checks");
  });

  it("carries the scan depth through", () => {
    const preview = toPreview({
      host: "example.com",
      depth: "deep",
      dnsOk: true,
      score: 90,
      grade: "A",
      totals: { fail: 0, warn: 0, pass: 14, unknown: 0 },
      checks: [{ status: "pass" }],
    });
    expect(preview.depth).toBe("deep");
  });
});

describe("parseAllowHeader", () => {
  it("splits and upper-cases the Allow header", () => {
    expect(parseAllowHeader("GET, post , OPTIONS")).toEqual(["GET", "POST", "OPTIONS"]);
  });

  it("returns an empty list for a missing header", () => {
    expect(parseAllowHeader(undefined)).toEqual([]);
    expect(parseAllowHeader("")).toEqual([]);
  });
});

describe("parseMx", () => {
  it("parses MX answers into priority and host", () => {
    expect(
      parseMx([
        { type: 15, data: "10 mail.example.com." },
        { type: 15, data: "20 Backup.Example.COM." },
        { type: 16, data: "ignored" },
      ])
    ).toEqual([
      { priority: 10, host: "mail.example.com" },
      { priority: 20, host: "backup.example.com" },
    ]);
  });

  it("ignores malformed answers", () => {
    expect(parseMx([{ type: 15, data: "" }, null])).toEqual([]);
  });
});

describe("classifyMx", () => {
  it("distinguishes none, null and normal", () => {
    expect(classifyMx([])).toEqual({ kind: "none", hosts: [] });
    expect(classifyMx([{ priority: 0, host: "." }])).toEqual({ kind: "null", hosts: [] });
    expect(
      classifyMx([
        { priority: 10, host: "mail.example.com" },
        { priority: 20, host: "mail.example.com" },
        { priority: 30, host: "backup.example.com" },
      ])
    ).toEqual({ kind: "normal", hosts: ["mail.example.com", "backup.example.com"] });
  });
});

describe("securityTxtLooksValid", () => {
  it("accepts a plain-text file with a Contact line", () => {
    expect(
      securityTxtLooksValid("Contact: mailto:security@example.com\nExpires: 2027-01-01T00:00:00Z", "text/plain")
    ).toBe(true);
  });

  it("rejects the site's HTML shell", () => {
    expect(securityTxtLooksValid("<!doctype html><html>Contact:</html>", "text/html")).toBe(false);
    expect(securityTxtLooksValid("<html>Contact: x</html>", "text/plain")).toBe(false);
  });

  it("rejects a file without Contact", () => {
    expect(securityTxtLooksValid("Expires: 2027-01-01", "text/plain")).toBe(false);
    expect(securityTxtLooksValid("", "text/plain")).toBe(false);
  });
});

describe("readCapped", () => {
  it("stops reading a response body after the byte cap", async () => {
    const res = new Response("a".repeat(1024 * 1024));
    const text = await readCapped(res, 1024);
    expect(text.length).toBe(1024);
  });

  it("returns short bodies unchanged", async () => {
    const res = new Response("hello");
    expect(await readCapped(res, 1024)).toBe("hello");
  });
});
