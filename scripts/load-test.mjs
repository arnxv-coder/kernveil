#!/usr/bin/env node
/* kernscan - lightweight load check.
 *
 * Fires a fixed number of concurrent requests for a short window and reports
 * throughput plus p50/p95/p99 latency, so a deploy can be compared before and
 * after a change without installing k6 or autocannon.
 *
 *   node scripts/load-test.mjs
 *   node scripts/load-test.mjs --url https://kernscan.in/api/health --concurrency 5 --duration 5
 */
function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index > -1 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function positiveInt(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback;
}

const url = arg("url", process.env.LOAD_TEST_URL || "https://kernscan.in/api/health");
const concurrency = Math.min(positiveInt(arg("concurrency", process.env.LOAD_TEST_CONCURRENCY), 5), 100);
const durationMs = Math.min(positiveInt(arg("duration", process.env.LOAD_TEST_SECONDS), 5), 60) * 1000;
const timeoutMs = positiveInt(arg("timeout", process.env.LOAD_TEST_TIMEOUT_MS), 15000);

const latencies = [];
const statuses = new Map();
const failures = [];
let inFlight = 0;
let peakInFlight = 0;
const deadline = Date.now() + durationMs;

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

async function request() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = performance.now();
  try {
    const res = await fetch(url, {
      headers: { "user-agent": "kernscan-load-test" },
      signal: controller.signal,
    });
    // Drain the body so connection reuse and server work are both measured.
    await res.arrayBuffer();
    statuses.set(res.status, (statuses.get(res.status) || 0) + 1);
    if (!res.ok) failures.push(`HTTP ${res.status}`);
  } catch (err) {
    failures.push(err.name === "AbortError" ? `timeout ${timeoutMs}ms` : err.message);
  } finally {
    clearTimeout(timer);
    latencies.push(performance.now() - started);
  }
}

async function worker() {
  while (Date.now() < deadline) {
    inFlight += 1;
    peakInFlight = Math.max(peakInFlight, inFlight);
    await request();
    inFlight -= 1;
  }
}

const wallStart = performance.now();
await Promise.all(Array.from({ length: concurrency }, worker));
const wallSeconds = (performance.now() - wallStart) / 1000;
const sorted = [...latencies].sort((a, b) => a - b);
const total = latencies.length;
const failed = failures.length;

console.log(`kernscan load test - ${url}`);
console.log(`concurrency ${concurrency}, duration ${(durationMs / 1000).toFixed(1)}s, peak in flight ${peakInFlight}`);
console.log(`requests ${total} in ${wallSeconds.toFixed(2)}s (${(total / wallSeconds).toFixed(1)} req/s)`);
console.log(
  `latency ms: p50 ${percentile(sorted, 50).toFixed(1)} | p95 ${percentile(sorted, 95).toFixed(1)} | p99 ${percentile(sorted, 99).toFixed(1)} | max ${(sorted[sorted.length - 1] || 0).toFixed(1)}`
);
console.log(`statuses: ${[...statuses.entries()].map(([code, count]) => `${code} x${count}`).join(", ") || "none"}`);

if (failed) {
  const counts = new Map();
  for (const reason of failures) counts.set(reason, (counts.get(reason) || 0) + 1);
  console.error(`failures: ${[...counts.entries()].map(([reason, count]) => `${reason} x${count}`).join("; ")}`);
  process.exitCode = 1;
}
