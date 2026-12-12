/* ============================================================
   Kernveil - real-user monitoring (Core Web Vitals).

   Collects LCP, CLS, INP, FCP and TTFB with PerformanceObserver and
   sends one small beacon per metric. It never throws into the app,
   never blocks rendering, and does nothing when the browser lacks
   the APIs. The endpoint stores samples only when a database is
   configured; without one the beacons are simply ignored.
   ============================================================ */

const ENDPOINT = "/api/vitals";

function send(name, value) {
  if (!Number.isFinite(value) || value < 0) return;
  const payload = JSON.stringify({
    name,
    value: Math.round(value * 100) / 100,
    path: window.location.pathname.slice(0, 64),
    vp: window.innerWidth < 768 ? "mobile" : "desktop",
  });
  try {
    if (navigator.sendBeacon) {
      navigator.sendBeacon(ENDPOINT, new Blob([payload], { type: "application/json" }));
      return;
    }
  } catch {
    /* fall through to fetch */
  }
  fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: payload,
    keepalive: true,
  }).catch(() => {});
}

function observe(type, handler) {
  try {
    const po = new PerformanceObserver((list) => handler(list.getEntries()));
    po.observe({ type, buffered: true });
    return po;
  } catch {
    return null;
  }
}

export function initRum() {
  if (typeof window === "undefined" || typeof PerformanceObserver === "undefined") return;
  // The endpoint only exists on the deployment (Vercel functions are not part
  // of `vite dev`/`vite preview`), so skip localhost to keep local consoles clean.
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname)) return;

  // Largest contentful paint: keep the last candidate seen.
  let lcp = 0;
  observe("largest-contentful-paint", (entries) => {
    for (const e of entries) lcp = e.startTime;
  });

  // Paint + network timings that are already available at startup.
  const nav = performance.getEntriesByType("navigation")[0];
  if (nav) send("TTFB", nav.responseStart);
  const paint = performance.getEntriesByType("paint").find((e) => e.name === "first-contentful-paint");
  if (paint) send("FCP", paint.startTime);

  // Interaction to next paint: the slowest interaction seen.
  let inp = 0;
  observe("event", (entries) => {
    for (const e of entries) if (e.interactionId) inp = Math.max(inp, e.duration);
  });

  // Cumulative layout shift, excluding shifts caused by the user.
  let cls = 0;
  observe("layout-shift", (entries) => {
    for (const e of entries) if (!e.hadRecentInput) cls += e.value;
  });

  const flush = () => {
    if (lcp) send("LCP", lcp);
    if (inp) send("INP", inp);
    if (cls > 0) send("CLS", cls);
  };
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.visibilityState === "hidden") flush();
    },
    { once: true }
  );
  window.addEventListener("pagehide", flush, { once: true });
}
