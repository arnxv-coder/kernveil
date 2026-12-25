/* ============================================================
   kernscan - structured logging + W3C tracing for API endpoints

   Every API handler is wrapped with instrument(route, handler), which:
     - assigns a request id and joins an incoming W3C traceparent
       (or starts a new trace), returning x-request-id / x-trace-id;
     - emits one JSON log line per request: route, method, path, status,
       duration_ms, request_id, trace_id (no bodies, no emails, no keys);
     - records duration_ms into the p95 latency monitor;
     - exports an OTLP/HTTP span when OTEL_EXPORTER_OTLP_ENDPOINT is set,
       so it shows up in any OpenTelemetry-compatible backend.

   Logs are one JSON object per line so Vercel log drains can index them.
   ============================================================ */

import crypto from "node:crypto";
import { recordLatency } from "./metrics.js";

const TRACEPARENT = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/i;
const ZERO = /^0+$/;

function traceContext(req) {
  const headers = (req && req.headers) || {};
  const tp = String(headers.traceparent || headers.Traceparent || "").trim();
  const m = TRACEPARENT.exec(tp);
  const valid = Boolean(m) && m[1] !== "ff" && !ZERO.test(m[2]) && !ZERO.test(m[3]);
  const traceId = valid ? m[2].toLowerCase() : crypto.randomBytes(16).toString("hex");
  const parentSpanId = valid ? m[3].toLowerCase() : null;
  const spanId = crypto.randomBytes(8).toString("hex");
  return { traceId, parentSpanId, spanId };
}

/** Emit one structured JSON log line. */
export function logEvent(level, event, fields = {}) {
  try {
    if (level === "info" && process.env.VITEST && process.env.LOG_IN_TESTS !== "1") return;
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      event,
      service: process.env.OTEL_SERVICE_NAME || "kernscan",
      ...fields,
    });
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.log(line);
  } catch {
    // Logging must never throw into a request.
  }
}

function otlpHeaders() {
  const out = { "Content-Type": "application/json" };
  const raw = process.env.OTEL_EXPORTER_OTLP_HEADERS;
  if (!raw) return out;
  for (const pair of String(raw).split(",")) {
    const i = pair.indexOf("=");
    if (i > 0) {
      try {
        out[pair.slice(0, i).trim()] = decodeURIComponent(pair.slice(i + 1).trim());
      } catch {
        out[pair.slice(0, i).trim()] = pair.slice(i + 1).trim();
      }
    }
  }
  return out;
}

/** Best-effort OTLP/HTTP span export; a no-op unless an endpoint is configured. */
function exportSpan({ route, traceId, spanId, parentSpanId, startNs, durationMs, status, req }) {
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  if (!endpoint || process.env.VITEST) return;
  try {
    const endNs = startNs + BigInt(Math.max(0, Math.round(durationMs * 1e6)));
    const attrs = [
      { key: "http.request.method", value: { stringValue: String((req && req.method) || "GET") } },
      { key: "http.response.status_code", value: { intValue: String(Number(status) || 200) } },
      { key: "http.route", value: { stringValue: route } },
    ];
    const span = {
      traceId,
      spanId,
      name: `${route}`,
      kind: 2,
      startTimeUnixNano: String(startNs),
      endTimeUnixNano: String(endNs),
      attributes: attrs,
      status: { code: Number(status) >= 500 ? 2 : 1 },
    };
    if (parentSpanId) span.parentSpanId = parentSpanId;
    const body = JSON.stringify({
      resourceSpans: [
        {
          resource: {
            attributes: [
              { key: "service.name", value: { stringValue: process.env.OTEL_SERVICE_NAME || "kernscan" } },
            ],
          },
          scopeSpans: [{ scope: { name: "kernscan.api", version: "1.0.0" }, spans: [span] }],
        },
      ],
    });
    const url = `${String(endpoint).replace(/\/+$/, "")}/v1/traces`;
    fetch(url, {
      method: "POST",
      headers: otlpHeaders(),
      body,
      signal: AbortSignal.timeout(1200),
    }).catch(() => {});
  } catch {
    // Tracing must never affect the response.
  }
}

/**
 * Wrap an API handler with request id / tracing / structured access logs.
 * Export as: `export default instrument("scan", handler)`.
 */
export function instrument(route, handler) {
  return async function instrumented(req, res) {
    const started = process.hrtime.bigint();
    const startNs = BigInt(Date.now()) * 1_000_000n + started % 1_000_000n;
    const { traceId, parentSpanId, spanId } = traceContext(req);
    const requestId = crypto.randomUUID();
    try {
      if (res && typeof res.setHeader === "function") {
        res.setHeader("x-request-id", requestId);
        res.setHeader("x-trace-id", traceId);
        res.setHeader("traceparent", `00-${traceId}-${spanId}-01`);
      }
    } catch {
      // Headers may already be unwritable on mocked or aborted responses.
    }
    let thrown = null;
    try {
      return await handler(req, res);
    } catch (err) {
      thrown = err;
      logEvent("error", "request_failed", {
        route,
        error: String((err && err.message) || err).slice(0, 200),
        request_id: requestId,
        trace_id: traceId,
      });
      throw err;
    } finally {
      const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
      const status = Number(thrown ? 500 : res && res.statusCode) || (thrown ? 500 : 200);
      const path = String((req && req.url) || "").split("?")[0].slice(0, 120);
      logEvent("info", "request", {
        route,
        method: String((req && req.method) || "GET"),
        path,
        status,
        duration_ms: Math.round(durationMs * 10) / 10,
        request_id: requestId,
        trace_id: traceId,
      });
      try {
        recordLatency(route, durationMs, status);
      } catch {
        // Ignore.
      }
      exportSpan({ route, traceId, spanId, parentSpanId, startNs, durationMs, status, req });
    }
  };
}
