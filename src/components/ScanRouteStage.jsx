import { useEffect, useRef, useState } from "react";
import { reducedMotion } from "../lib/web.js";

/*
 * The scan route: a drawn-path scroll stage.
 * Six legs ink themselves as the visitor scrolls the runway; a marker rides the
 * line, the checks-read counter ticks up, and the step copy cross-fades with
 * the leg (opacity, lift and blur are all driven by scroll progress, so text
 * never pops in). The geometry and captions match the checks the scanner
 * actually runs.
 */

const START = { x: 44, y: 150 };
const STATIONS = [
  { id: "dns", label: "DNS", x: 136, y: 82, labelY: 46 },
  { id: "tls", label: "TLS", x: 250, y: 218, labelY: 257 },
  { id: "headers", label: "Headers", x: 364, y: 82, labelY: 46 },
  { id: "exposure", label: "Exposure", x: 478, y: 218, labelY: 257 },
  { id: "email", label: "Email", x: 592, y: 82, labelY: 46 },
  { id: "report", label: "Report", x: 700, y: 150, labelY: 184 },
];

const POINTS = [START, ...STATIONS];

function legPath(from, to) {
  const dx = to.x - from.x;
  return `M ${from.x} ${from.y} C ${(from.x + dx * 0.45).toFixed(1)} ${from.y}, ${(to.x - dx * 0.45).toFixed(1)} ${to.y}, ${to.x} ${to.y}`;
}

const LEGS = STATIONS.map((station, i) => ({
  id: station.id,
  d: legPath(POINTS[i], POINTS[i + 1]),
}));

const ROUTE = [
  {
    kicker: "DNS",
    title: "Resolve the domain",
    body: "Read what the domain publishes: where mail goes, whether DNS answers are signed, and who may issue certificates.",
    checks: 3,
    log: [
      { tag: "pass", rec: "MX 10 mail.yourdomain.com" },
      { tag: "warn", rec: "DNSSEC · not signed" },
    ],
  },
  {
    kicker: "TLS",
    title: "Open the connection",
    body: "Follow the first request over plain HTTP: does it redirect to HTTPS and stay there, send HSTS, and present a certificate with time left on it?",
    checks: 2,
    log: [
      { tag: "pass", rec: "HTTP 308 → HTTPS · HSTS on" },
      { tag: "pass", rec: "certificate valid for 64 days" },
    ],
  },
  {
    kicker: "Headers",
    title: "Read the response",
    body: "Inspect the headers that tell a browser what it may load, frame and share: CSP, X-Frame-Options, nosniff, Referrer-Policy and Permissions-Policy.",
    checks: 1,
    log: [
      { tag: "pass", rec: "CSP · X-Frame-Options · nosniff" },
      { tag: "warn", rec: "Permissions-Policy · missing" },
    ],
  },
  {
    kicker: "Exposure",
    title: "Probe for exposed files",
    body: "Ask for the paths that should never be public: environment files, git config, backups and credentials. Anything that answers 200 is a finding.",
    checks: 1,
    log: [
      { tag: "pass", rec: "/.env → 404" },
      { tag: "pass", rec: "/.git/config → 404" },
    ],
  },
  {
    kicker: "Email",
    title: "Check who can send as you",
    body: "Compare mail records: SPF lists who may send, DKIM proves the message was signed, and DMARC tells inboxes what to do when either fails.",
    checks: 3,
    log: [
      { tag: "pass", rec: "SPF · include:mail.yourdomain.com -all" },
      { tag: "warn", rec: "DMARC · p=none" },
    ],
  },
  {
    kicker: "Report",
    title: "Grade the evidence",
    body: "Each check becomes a severity, the exact record behind it, and a plain-English fix. Fix the top finding, scan again, watch the grade move.",
    checks: 1,
    log: [
      { tag: "out", rec: "score 78 / 100 · grade B" },
      { tag: "out", rec: "4 fixes, ranked by impact" },
    ],
  },
];

const TOTAL_CHECKS = ROUTE.reduce((sum, leg) => sum + leg.checks, 0);
const CUMULATIVE = ROUTE.reduce((acc, leg) => {
  acc.push((acc.length ? acc[acc.length - 1] : 0) + leg.checks);
  return acc;
}, []);
const FULL_ROUTE = LEGS.map((leg) => leg.d).join(" ");
const TICKS = Array.from({ length: 19 }, (_, i) => 20 + i * 40);
const TAG_LABEL = { pass: "PASS", warn: "WARN", out: "OUT" };

const pad2 = (n) => String(n).padStart(2, "0");
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeOutCubic = (t) => 1 - (1 - t) ** 3;
const smoothstep = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/* Scroll-linked state for one step pane, given its signed distance x = u - i
   from the playhead (0 = this step owns the stage, +1 = next step begins). */
function paneState(x, i, count) {
  // Each step fades out completely (0.76 → 1.0) before the next fades in
  // (0 → 0.24), so copy never overlaps and never pops.
  const enter = i === 0 ? 1 : smoothstep(0, 0.24, x);
  const exit = i === count - 1 ? 1 : 1 - smoothstep(0.76, 1, x);
  const o = enter * exit;
  return {
    o,
    y: (1 - enter) * 18 - (1 - exit) * 14,
    blur: (1 - o) * 6,
  };
}

export default function ScanRouteStage() {
  const [active, setActive] = useState(0);
  const runwayRef = useRef(null);
  const pinRef = useRef(null);
  const legRefs = useRef([]);
  const stationRefs = useRef([]);
  const labelRefs = useRef([]);
  const paneRefs = useRef([]);
  const riderRef = useRef(null);
  const counterRef = useRef(null);
  const barRef = useRef(null);
  const activeRef = useRef(0);

  useEffect(() => {
    const runway = runwayRef.current;
    const pin = pinRef.current;
    const legs = legRefs.current.slice(0, ROUTE.length);
    const stations = stationRefs.current;
    const panes = paneRefs.current.slice(0, ROUTE.length);
    const labels = labelRefs.current.slice(0, ROUTE.length);
    const rider = riderRef.current;
    const counter = counterRef.current;
    const bar = barRef.current;
    if (!runway || !pin || !rider || !counter || !bar || legs.some((path) => !path)) {
      return undefined;
    }

    const settlePanes = (showIndex) => {
      panes.forEach((pane, i) => {
        if (!pane) return;
        const on = i === showIndex;
        pane.style.opacity = on ? "1" : "0";
        pane.style.transform = "none";
        pane.style.filter = "none";
        pane.style.visibility = on ? "visible" : "hidden";
        pane.setAttribute("aria-hidden", on ? "false" : "true");
      });
    };

    if (reducedMotion()) {
      legs.forEach((path) => {
        path.style.strokeDashoffset = "0";
      });
      stations.forEach((node) => {
        if (node) {
          node.classList.add("is-done");
          node.classList.remove("is-active");
        }
      });
      labels.forEach((label, i) => label?.classList.add("is-done", i === ROUTE.length - 1 && "is-active"));
      counter.textContent = String(TOTAL_CHECKS);
      bar.style.transform = "scaleX(1)";
      settlePanes(ROUTE.length - 1);
      activeRef.current = ROUTE.length - 1;
      setActive(ROUTE.length - 1);
      return undefined;
    }

    // Very short viewports (landscape phones) unpin the stage and let the
    // caption change as the stage travels through the viewport instead.
    const shortQuery = window.matchMedia("(max-height: 560px)");
    let raf = 0;

    const apply = () => {
      raf = 0;
      const rect = runway.getBoundingClientRect();
      let p;
      if (shortQuery.matches) {
        const vh = window.innerHeight || 1;
        p = clamp01((vh - rect.top) / (rect.height + vh - 60));
      } else {
        const travel = runway.offsetHeight - pin.offsetHeight;
        if (travel <= 0) return;
        const stuckTop = parseFloat(getComputedStyle(pin).top) || 0;
        p = clamp01((stuckTop - rect.top) / travel);
      }

      const u = Math.min(p / 0.94, 1) * legs.length;
      const idx = Math.min(legs.length - 1, Math.floor(u));
      const k = easeOutCubic(clamp01(u - idx));

      // Step copy: fade, lift and blur are functions of the same progress
      // value that draws the route, so each sentence leaves before the next
      // one arrives instead of snapping into place.
      panes.forEach((pane, i) => {
        if (!pane) return;
        const { o, y, blur } = paneState(u - i, i, legs.length);
        pane.style.opacity = o.toFixed(3);
        pane.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
        pane.style.filter = o > 0.995 ? "none" : `blur(${blur.toFixed(2)}px)`;
        const hidden = o < 0.02;
        pane.style.visibility = hidden ? "hidden" : "visible";
        pane.setAttribute("aria-hidden", i === idx ? "false" : "true");
      });

      legs.forEach((path, i) => {
        const progress = easeOutCubic(clamp01(u - i));
        path.style.strokeDashoffset = String(1 - progress);
      });

      stations.forEach((node, i) => {
        if (!node) return;
        node.classList.toggle("is-done", u >= i + 1 - 1e-9);
        node.classList.toggle("is-active", i === idx);
      });

      labels.forEach((label, i) => {
        if (!label) return;
        label.classList.toggle("is-done", u >= i + 1 - 1e-9);
        label.classList.toggle("is-active", i === idx);
      });

      const path = legs[idx];
      const pt = path.getPointAtLength(path.getTotalLength() * k);
      rider.style.left = `${((pt.x / 744) * 100).toFixed(3)}%`;
      rider.style.top = `${((pt.y / 292) * 100).toFixed(3)}%`;

      const from = idx === 0 ? 0 : CUMULATIVE[idx - 1];
      const value = from + (CUMULATIVE[idx] - from) * k;
      counter.textContent = pad2(Math.round(value));
      bar.style.transform = `scaleX(${(value / TOTAL_CHECKS).toFixed(4)})`;

      if (idx !== activeRef.current) {
        activeRef.current = idx;
        setActive(idx);
      }
    };

    const request = () => {
      if (!raf) raf = requestAnimationFrame(apply);
    };

    apply();
    window.addEventListener("scroll", request, { passive: true });
    window.addEventListener("resize", request);
    shortQuery.addEventListener("change", request);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("scroll", request);
      window.removeEventListener("resize", request);
      shortQuery.removeEventListener("change", request);
    };
  }, []);

  const leg = ROUTE[active];

  return (
    <div className="rt-runway" ref={runwayRef}>
      <div className="rt-pin" ref={pinRef}>
        <div className="container">
          <div className="section-head rt-head" data-reveal>
            <h2 className="section-title">From your domain to a clear report</h2>
            <p className="section-lede">No account, no install, no security team required.</p>
          </div>

          <div className="rt-stage">
            <div className="rt-copy rt-panes">
              {ROUTE.map((step, i) => (
                <div
                  key={step.kicker}
                  className="rt-pane"
                  ref={(el) => {
                    paneRefs.current[i] = el;
                  }}
                  style={{
                    opacity: i === 0 ? 1 : 0,
                    transform: i === 0 ? "none" : "translate3d(0, 16px, 0)",
                    visibility: i === 0 ? "visible" : "hidden",
                  }}
                  aria-hidden={i === 0 ? "false" : "true"}
                >
                  <div className="rt-meta mono" aria-hidden="true">
                    <span className="rt-step">
                      {pad2(i + 1)} <span className="rt-of">/ {pad2(ROUTE.length)}</span>
                    </span>
                    <span className="rt-kicker">{step.kicker}</span>
                  </div>
                  <h3 className="rt-title">{step.title}</h3>
                  <p className="rt-body">{step.body}</p>
                  <ul className="rt-log mono" aria-hidden="true">
                    {step.log.map((row) => (
                      <li key={row.rec} className={`rt-log-row rt-log-${row.tag}`}>
                        <span className="rt-log-tag">{TAG_LABEL[row.tag]}</span>
                        <span className="rt-log-rec">{row.rec}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            <figure className="rt-figure">
              <div className="rt-hud mono">
                <span className="rt-hud-name">Scan route</span>
                <span className="rt-readout" aria-hidden="true">
                  Checks read <b ref={counterRef}>00</b>
                  <span className="rt-of"> / {TOTAL_CHECKS}</span>
                </span>
              </div>

              <div className="rt-track">
                <div className="rt-bar" aria-hidden="true">
                  <span ref={barRef} />
                </div>

                <svg
                  className="rt-svg"
                  viewBox="0 0 744 292"
                  role="img"
                  aria-label="A scan route through six stations: DNS, TLS, headers, exposure, email and the graded report, with 11 checks read along the way."
                >
                  <g className="rt-ruler" aria-hidden="true">
                    {TICKS.map((x) => (
                      <line key={x} x1={x} y1="286" x2={x} y2="292" />
                    ))}
                  </g>
                  <path className="rt-ghost" d={FULL_ROUTE} aria-hidden="true" />
                  <g className="rt-legs">
                    {LEGS.map((item, i) => (
                      <path
                        key={item.id}
                        ref={(el) => {
                          legRefs.current[i] = el;
                        }}
                        d={item.d}
                        pathLength="1"
                        strokeDasharray="1 1"
                        strokeDashoffset="1"
                      />
                    ))}
                  </g>
                  <g className="rt-node rt-node--start is-done" transform={`translate(${START.x} ${START.y})`}>
                    <circle className="rt-n-ring" r="12" />
                    <circle className="rt-n-core" r="5" />
                  </g>
                  {STATIONS.map((station, i) => (
                    <g
                      key={station.id}
                      ref={(el) => {
                        stationRefs.current[i] = el;
                      }}
                      className="rt-node"
                      transform={`translate(${station.x} ${station.y})`}
                    >
                      <circle className="rt-n-ring" r="12" />
                      <circle className="rt-n-core" r="5" />
                    </g>
                  ))}
                </svg>

                <div className="rt-labels" aria-hidden="true">
                  {STATIONS.map((station, i) => (
                    <span
                      key={station.id}
                      ref={(el) => {
                        labelRefs.current[i] = el;
                      }}
                      className={`rt-label${station.id === "report" ? " rt-label--end" : ""}`}
                      style={{
                        left: `${((station.x / 744) * 100).toFixed(2)}%`,
                        top: `${((station.labelY / 292) * 100).toFixed(2)}%`,
                      }}
                    >
                      {station.label}
                    </span>
                  ))}
                </div>

                <span
                  className="rt-rider"
                  ref={riderRef}
                  style={{ left: `${((START.x / 744) * 100).toFixed(2)}%`, top: `${((START.y / 292) * 100).toFixed(2)}%` }}
                  aria-hidden="true"
                />
              </div>
            </figure>

            <p className="sr-only" aria-live="polite" aria-atomic="true">
              Step {active + 1} of {ROUTE.length}: {leg.title}.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
