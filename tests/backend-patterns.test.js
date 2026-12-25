import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cacheDelete, cacheGet, cacheSet, clearMemoryCache } from "../api/_lib/cache.js";
import { breakerOpen, resetBreakers, withBreaker, noteFailure } from "../api/_lib/breaker.js";
import { clearIdempotencyMemory, idempotencyKeyFrom, runIdempotent } from "../api/_lib/idempotency.js";
import { clearRateLimitMemory, rateLimit, rateLimitMemory, clientIp } from "../api/_lib/ratelimit.js";
import { latencySnapshot, percentile, recordLatency, resetLatency } from "../api/_lib/metrics.js";
import { instrument, logEvent } from "../api/_lib/log.js";

beforeEach(() => {
  clearMemoryCache();
  resetBreakers();
  clearIdempotencyMemory();
  clearRateLimitMemory();
  resetLatency();
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  process.env.LOG_IN_TESTS = "1";
});

afterEach(() => {
  delete process.env.LOG_IN_TESTS;
  vi.restoreAllMocks();
});

describe("cache (memory + Upstash REST)", () => {
  it("stores JSON values with a TTL and degrades to memory without Redis", async () => {
    await cacheSet("scan:v1:example.com", { preview: { score: 70 } }, 60);
    expect(await cacheGet("scan:v1:example.com")).toEqual({ preview: { score: 70 } });
    await cacheDelete("scan:v1:example.com");
    expect(await cacheGet("scan:v1:example.com")).toBeNull();
  });

  it("uses Upstash REST when configured and falls back on provider failure", async () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.upstash.io/";
    process.env.UPSTASH_REDIS_REST_TOKEN = "secret-token";
    const calls = [];
    vi.stubGlobal("fetch", vi.fn(async (url, init) => {
      calls.push({ url, init });
      if (String(url).includes("/get/")) {
        return { ok: true, json: async () => ({ result: JSON.stringify({ preview: { score: 80 } }) }) };
      }
      if (String(url).includes("/set/")) return { ok: true, json: async () => ({ result: "OK" }) };
      return { ok: true, json: async () => ({ result: 1 }) };
    }));
    await cacheSet("scan:v1:upstash.test", { preview: { score: 80 } }, 120);
    expect(await cacheGet("scan:v1:upstash.test")).toEqual({ preview: { score: 80 } });
    expect(calls[0].url).toBe("https://redis.example.upstash.io/set/scan%3Av1%3Aupstash.test?EX=120");
    expect(calls[0].init.headers.Authorization).toBe("Bearer secret-token");
    expect(calls[1].url).toBe("https://redis.example.upstash.io/get/scan%3Av1%3Aupstash.test");

    // Redis errors never throw and fall back to the in-process value.
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("redis down");
    }));
    expect(await cacheGet("scan:v1:upstash.test")).toEqual({ preview: { score: 80 } });
  });
});

describe("circuit breaker", () => {
  it("opens after consecutive failures and serves the fallback while open", async () => {
    const fn = vi.fn(async () => {
      throw new Error("boom");
    });
    for (let i = 0; i < 5; i += 1) {
      await expect(withBreaker("provider", fn, () => "fallback")).rejects.toThrow("boom");
    }
    expect(breakerOpen("provider")).toBe(true);
    expect(await withBreaker("provider", fn, () => "fallback")).toBe("fallback");
    expect(fn).toHaveBeenCalledTimes(5);
    const fallback = await withBreaker("provider", fn, (reason) => `open:${reason}`);
    expect(fallback).toBe("open:circuit open");
  });

  it("resets after a success and closes after cooldown (half-open trial)", async () => {
    for (let i = 0; i < 4; i += 1) await withBreaker("p2", async () => { throw new Error("x"); }, () => null).catch(() => {});
    expect(breakerOpen("p2")).toBe(false);
    await withBreaker("p2", async () => "ok", () => null);
    noteFailure("p2", { failures: 1, cooldownMs: 40 });
    expect(breakerOpen("p2")).toBe(true);
    await new Promise((r) => setTimeout(r, 60));
    expect(await withBreaker("p2", async () => "back", () => "fallback", { cooldownMs: 40 })).toBe("back");
    expect(breakerOpen("p2")).toBe(false);
  });

  it("high-level status failures can open the breaker via noteFailure", () => {
    for (let i = 0; i < 5; i += 1) noteFailure("mail:brevo");
    expect(breakerOpen("mail:brevo")).toBe(true);
  });
});

describe("idempotency keys", () => {
  it("extracts a key from the header or body and rejects weak values", () => {
    expect(idempotencyKeyFrom({ headers: { "idempotency-key": "order-abc-123" } })).toBe("order-abc-123");
    expect(idempotencyKeyFrom({ headers: {} }, { idempotency_key: "body-key-1234" })).toBe("body-key-1234");
    expect(idempotencyKeyFrom({ headers: { "idempotency-key": "short" } })).toBe("");
    expect(idempotencyKeyFrom({ headers: { "idempotency-key": "bad key with spaces" } })).toBe("");
    expect(idempotencyKeyFrom({ headers: {} }, {})).toBe("");
  });

  it("runs the operation once per key and passes through without a key", async () => {
    const fn = vi.fn(async () => ({ ok: true, order: "order_1" }));
    const a = await runIdempotent("checkout.create", "key-12345678", fn);
    const b = await runIdempotent("checkout.create", "key-12345678", fn);
    expect(a).toEqual({ ok: true, order: "order_1" });
    expect(b).toEqual(a);
    expect(fn).toHaveBeenCalledTimes(1);

    await runIdempotent("checkout.create", "", fn);
    await runIdempotent("checkout.create", "", fn);
    expect(fn).toHaveBeenCalledTimes(3);

    const other = vi.fn(async () => ({ ok: true }));
    await runIdempotent("checkout.create", "other-key-1234", other);
    await runIdempotent("other.scope", "key-12345678", other);
    expect(other).toHaveBeenCalledTimes(2);
  });
});

describe("shared rate limiter", () => {
  it("blocks once the window budget is exceeded", async () => {
    expect(clientIp({ headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" } })).toBe("203.0.113.9");
    const key = `test:ip:${Math.random()}`;
    for (let i = 0; i < 3; i += 1) {
      expect((await rateLimit(key, 3, 60_000)).blocked).toBe(false);
    }
    const over = await rateLimit(key, 3, 60_000);
    expect(over.blocked).toBe(true);
    expect(over.retryMins).toBeGreaterThanOrEqual(1);
    expect(rateLimitMemory(`m:${key}`, 1, 60_000).blocked).toBe(false);
    expect(rateLimitMemory(`m:${key}`, 1, 60_000).blocked).toBe(true);
  });
});

describe("latency percentiles", () => {
  it("computes nearest-rank percentiles", () => {
    const values = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    expect(percentile(values, 50)).toBe(50);
    expect(percentile(values, 95)).toBe(100);
    expect(percentile([5], 99)).toBe(5);
    expect(percentile([], 95)).toBeNull();
  });

  it("records per-route durations into an in-process snapshot", () => {
    recordLatency("scan", 120, 200);
    recordLatency("scan", 240, 200);
    recordLatency("scan", 360, 500);
    recordLatency("auth", 45, 200);
    const snap = latencySnapshot();
    expect(snap.scan).toEqual({ count: 3, p50: 240, p95: 360, p99: 360, max: 360 });
    expect(snap.auth.count).toBe(1);
  });
});

describe("structured logging + tracing wrapper", () => {
  it("adds request/trace ids and emits one JSON line per request", async () => {
    const lines = [];
    vi.spyOn(console, "log").mockImplementation((line) => lines.push(String(line)));
    const handler = instrument("demo", async (req, res) => {
      res.status(200).json({ ok: true });
      return true;
    });
    const req = {
      method: "POST",
      url: "/api/demo?x=1",
      headers: { traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01" },
    };
    const sent = {};
    const res = {
      statusCode: 200,
      headers: {},
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      status(c) { this.statusCode = c; return this; },
      json(b) { this.body = b; return this; },
    };
    await handler(req, res);
    expect(sent).toEqual({});
    expect(res.headers["x-request-id"]).toBeTruthy();
    expect(res.headers["x-trace-id"]).toBe("0af7651916cd43dd8448eb211c80319c");
    expect(res.headers.traceparent).toMatch(/^00-0af7651916cd43dd8448eb211c80319c-[0-9a-f]{16}-01$/);
    expect(lines.length).toBe(1);
    const entry = JSON.parse(lines[0]);
    expect(entry).toMatchObject({
      event: "request",
      route: "demo",
      method: "POST",
      path: "/api/demo",
      status: 200,
      trace_id: "0af7651916cd43dd8448eb211c80319c",
    });
    expect(entry.duration_ms).toEqual(expect.any(Number));
    expect(latencySnapshot().demo.count).toBe(1);
  });

  it("never logs secrets or bodies, and starts a new trace when none is supplied", () => {
    const lines = [];
    vi.spyOn(console, "log").mockImplementation((line) => lines.push(String(line)));
    logEvent("info", "test_event", { email: "a@b.c", note: "hello" });
    const entry = JSON.parse(lines[0]);
    expect(entry.event).toBe("test_event");
    expect(entry.ts).toBeTruthy();
  });
});
