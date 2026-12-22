import test from "node:test";
import assert from "node:assert/strict";
import {
  CHECKS,
  DEEP_CHECK_IDS,
  PREMIUM_CHECK_IDS,
  STANDARD_CHECK_IDS,
  isBlockedAddress,
  normalizeHost,
  parseAllowHeader,
  scan,
} from "../src/index.js";

test("the curated set has 11 standard, 3 premium, and 3 deep checks", () => {
  assert.equal(STANDARD_CHECK_IDS.length, 11);
  assert.equal(PREMIUM_CHECK_IDS.length, 3);
  assert.equal(DEEP_CHECK_IDS.length, 3);
  assert.equal(CHECKS.length, 17);
  assert.deepEqual(
    CHECKS.filter((c) => c.tier === "premium").map((c) => c.id),
    [...PREMIUM_CHECK_IDS]
  );
  assert.deepEqual(
    CHECKS.filter((c) => c.tier === "deep").map((c) => c.id),
    [...DEEP_CHECK_IDS]
  );
  assert.ok(CHECKS.every((c) => c.title && c.tier));
});

test("normalizeHost strips scheme, path, port and casing", () => {
  assert.equal(normalizeHost("https://Example.com:443/path?q=1"), "example.com");
  assert.equal(normalizeHost("user@sub.example.co.in:8080"), "sub.example.co.in");
  assert.throws(() => normalizeHost("example.com."));
  assert.throws(() => normalizeHost("not a domain"));
  assert.throws(() => normalizeHost("http://10.0.0.1/"));
});

test("isBlockedAddress refuses loopback, private, link-local and metadata ranges", () => {
  for (const ip of ["127.0.0.1", "10.0.0.1", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0"]) {
    assert.equal(isBlockedAddress(ip), true, ip);
  }
  for (const ip of ["93.184.216.34", "1.1.1.1", "2606:2800:220:1::1"]) {
    assert.equal(isBlockedAddress(ip), false, ip);
  }
  assert.equal(isBlockedAddress("::1"), true);
  assert.equal(isBlockedAddress("fe80::1"), true);
  assert.equal(isBlockedAddress("fc00::1"), true);
});

test("parseAllowHeader upper-cases and trims the method list", () => {
  assert.deepEqual(parseAllowHeader("get, POST ,options"), ["GET", "POST", "OPTIONS"]);
  assert.deepEqual(parseAllowHeader(undefined), []);
});

test("scan rejects a malformed host before touching the network", async () => {
  await assert.rejects(() => scan("not a domain"));
});
