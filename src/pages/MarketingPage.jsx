import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { BrandMark, ArrowIcon } from "../components/Icons.jsx";
import { useMarketingFx } from "../hooks/useMarketingFx.js";
import { SELF_SCAN } from "../data/selfScan.js";
import { getRef } from "../lib/attribution.js";

const SAFEGUARDS = [
  {
    title: "HTTPS only",
    note: "Strict transport security on every response. Nothing is served over plain HTTP.",
    path: "M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z",
  },
  {
    title: "One-time codes",
    note: "HttpOnly cookie, ten-minute expiry, locked after five wrong attempts.",
    path: "M15.75 5.25a3 3 0 0 1 3 3m3 0a6 6 0 0 1-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1 1 21.75 8.25Z",
  },
  {
    title: "Rate-limited",
    note: "Scan and code endpoints are capped per IP and per address.",
    path: "M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  },
  {
    title: "No tracking",
    note: "No ad pixels, no third-party analytics. One first-party performance beacon.",
    path: "M3.98 8.223A10.477 10.477 0 0 0 1.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.451 10.451 0 0 1 12 4.5c4.756 0 8.773 3.162 10.065 7.498a10.522 10.522 0 0 1-4.293 5.774M6.228 6.228 3 3m3.228 3.228 3.65 3.65m7.894 7.894L21 21m-3.228-3.228-3.65-3.65m0 0a3 3 0 1 0-4.243-4.243",
  },
  {
    title: "Private ranges blocked",
    note: "The scanner refuses internal addresses before it sends a single request.",
    path: "M9 12.75 11.25 15 15 9.75M21 12c0 1.268-.63 2.39-1.593 3.068a3.745 3.745 0 0 1-1.043 3.296 3.745 3.745 0 0 1-3.296 1.043A3.745 3.745 0 0 1 12 21c-1.268 0-2.39-.63-3.068-1.593a3.746 3.746 0 0 1-3.296-1.043 3.745 3.745 0 0 1-1.043-3.296A3.745 3.745 0 0 1 3 12c0-1.268.63-2.39 1.593-3.068a3.745 3.745 0 0 1 1.043-3.296 3.746 3.746 0 0 1 3.296-1.043A3.746 3.746 0 0 1 12 3c1.268 0 2.39.63 3.068 1.593a3.746 3.746 0 0 1 3.296 1.043 3.746 3.746 0 0 1 1.043 3.296A3.745 3.745 0 0 1 21 12Z",
  },
  {
    title: "Delete on request",
    note: "Reply to any email and we delete your saved address and scans.",
    path: "M21.75 6.75v10.5a2.25 2.25 0 0 1-2.25 2.25h-15a2.25 2.25 0 0 1-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0 0 19.5 4.5h-15a2.25 2.25 0 0 0-2.25 2.25m19.5 0v.243a2.25 2.25 0 0 1-1.07 1.916l-7.5 4.615a2.25 2.25 0 0 1-2.36 0L3.32 8.91a2.25 2.25 0 0 1-1.07-1.916V6.75",
  },
];

const STEPS = [
  {
    num: "01",
    title: "Scan your website",
    body: "Enter a domain you own. We run live DNS and HTTP checks against it. Nothing is generated or guessed.",
    list: [
      { done: true, text: "HTTPS and certificate" },
      { done: true, text: "Security headers" },
      { done: true, text: "Email authentication (SPF, DMARC)" },
    ],
  },
  {
    num: "02",
    title: "Understand every finding",
    body: "Each issue comes with what we found, the exact record behind it, and why it matters. Written for a founder, not a pentester.",
    list: [
      { done: true, text: "Plain-English explanation" },
      { done: true, text: "The evidence attached" },
      { done: true, text: "Severity you can trust" },
    ],
  },
  {
    num: "03",
    title: "Fix what matters first",
    body: "Every finding includes a concrete next step. Mark it fixed, re-scan, and watch your grade improve.",
    list: [
      { done: true, text: "A clear next step" },
      { done: true, text: "Before/after grade" },
      { done: true, text: "Full report by email" },
    ],
  },
];

// Kept in sync with api/_lib/plans.js - the server is the source of truth for
// the actual allowance; this list is only what the page shows.
const PLANS = [
  {
    id: "free",
    name: "Free",
    monthly: 0,
    blurb: "For a one-off check.",
    features: [
      "Unlimited standard scans",
      "2 deep scans per week",
      "Every finding with evidence and a fix",
      "Full report by email",
    ],
  },
  {
    id: "essential",
    name: "Essential",
    monthly: 299,
    blurb: "One site, watched weekly.",
    features: [
      "Everything in Free",
      "7 deep scans per week",
      "Weekly monitoring re-scans (private beta)",
      "Email alerts for changes and expiring certificates",
    ],
  },
  {
    id: "elite",
    name: "Elite",
    monthly: 499,
    featured: true,
    blurb: "A whole portfolio, watched closely.",
    features: [
      "Everything in Essential",
      "50 deep scans per week",
      "Enough depth for many domains",
      "Same monitoring beta, more headroom",
    ],
  },
];

const FAQ = [
  {
    q: "Is the scan really free?",
    a: "Yes. Standard scans are free and unlimited, with no account needed. Deep scans - which add subdomain, redirect and HTTP-method checks plus a longer exposed-file list - have a weekly allowance: 2 on the Free plan, more on paid plans.",
  },
  {
    q: "What do you actually check?",
    a: "HTTPS enforcement and HSTS, the TLS certificate, browser security headers, SPF/DKIM/DMARC, DNSSEC, CAA, MX routing, security.txt and a list of commonly exposed files. Every result comes from a live DNS or HTTP request - nothing is generated.",
  },
  {
    q: "Do you store my domain or report?",
    a: "A scan without an email stores nothing. If you ask for the full report, we store your address and that scan so we can answer follow-ups - reply to any email and we delete them. No ad pixels, no third-party analytics.",
  },
  {
    q: "Can I fix a finding and re-check it?",
    a: "Yes. Mark findings as fixed as you work through them, then re-scan: the checks run again against your live domain and the list resets to what the scanner actually sees.",
  },
  {
    q: "Is this a penetration test?",
    a: "No. It is an automated, best-effort check of publicly reachable configuration - a fast first pass, not a professional security assessment. Only scan domains you own or are authorised to test.",
  },
  {
    q: "When can I get monitoring?",
    a: "Monitoring is in private beta. The paid plans are waitlist-only right now: join with your name, domain and email and we will write to you when a slot opens. Nothing is charged until then.",
  },
  {
    q: "How is the grade calculated?",
    a: "Each check carries a weight based on impact - missing DMARC matters more than a missing CAA record. The score deducts for what failed or needs work, and the letter grade is a band of that score.",
  },
];

const CHECK_META = {
  fail: { label: "Failing", sev: "sev-critical" },
  warn: { label: "Needs work", sev: "sev-high" },
  unknown: { label: "Not checked", sev: "sev-low" },
  pass: { label: "Passing", sev: "sev-resolved" },
};

const CAPTURED_LABEL =
  new Date(SELF_SCAN.scannedAt)
    .toLocaleString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    })
    .replace(",", "") + " UTC";

const SELF_ISSUES = SELF_SCAN.totals.fail + SELF_SCAN.totals.warn;

const FORBES_URL =
  "https://www.forbes.com/sites/jodiecook/2026/03/20/vibe-coding-has-a-massive-security-problem/";

/** "https://www.Example.com/path" -> "example.com". */
function cleanDomainInput(raw) {
  let v = String(raw || "").trim().toLowerCase();
  v = v.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  v = v.split("/")[0].split("?")[0].split("#")[0];
  return v.replace(/:\d+$/, "").replace(/^www\./, "").replace(/\.$/, "");
}

const EMPTY_WAITLIST = { name: "", domain: "", email: "", plan: "essential", billing: "monthly", website: "" };

/* ============================================================
   MarketingPage
   ============================================================ */
export default function MarketingPage() {
  const rootRef = useRef(null);
  const navigate = useNavigate();
  const [modalKey, setModalKey] = useState(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [annual, setAnnual] = useState(false);
  const [heroDomain, setHeroDomain] = useState("");
  const [heroError, setHeroError] = useState(null);
  const [waitlist, setWaitlist] = useState(EMPTY_WAITLIST);
  const [waitlistState, setWaitlistState] = useState({ busy: false, error: null, field: null, done: false });

  // Safeguards strip: edge fades while it scrolls, drag-to-scroll with a mouse.
  const stripRef = useRef(null);
  const dragState = useRef(null);
  const [stripEdges, setStripEdges] = useState({ left: false, right: false });

  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const update = () => {
      setStripEdges({
        left: el.scrollLeft > 2,
        right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2,
      });
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    ro?.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      ro?.disconnect();
    };
  }, []);

  const onStripPointerDown = (e) => {
    const el = stripRef.current;
    if (!el || e.pointerType === "touch" || el.scrollWidth <= el.clientWidth) return;
    dragState.current = { startX: e.clientX, startLeft: el.scrollLeft };
    el.setPointerCapture(e.pointerId);
  };

  const onStripPointerMove = (e) => {
    const el = stripRef.current;
    if (!el || !dragState.current) return;
    el.classList.add("is-dragging");
    el.scrollLeft = dragState.current.startLeft - (e.clientX - dragState.current.startX);
  };

  const endStripDrag = () => {
    dragState.current = null;
    stripRef.current?.classList.remove("is-dragging");
  };

  const location = useLocation();
  useEffect(() => {
    if (location.hash) {
      const target = document.getElementById(location.hash.slice(1));
      if (target) {
        requestAnimationFrame(() => target.scrollIntoView({ behavior: "auto", block: "start" }));
      }
    } else {
      window.scrollTo(0, 0);
    }
  }, [location.hash, location.pathname]);

  useMarketingFx(rootRef);

  useEffect(() => {
    const open = modalKey !== null || mobileOpen;
    if (open) document.documentElement.classList.add("no-scroll");
    else document.documentElement.classList.remove("no-scroll");
    return () => document.documentElement.classList.remove("no-scroll");
  }, [modalKey, mobileOpen]);

  useEffect(() => {
    if (!modalKey && !mobileOpen) return;
    const onKey = (e) => {
      if (e.key === "Escape") {
        if (modalKey) closeModal();
        if (mobileOpen) setMobileOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalKey, mobileOpen]);

  const lastFocus = useRef(null);
  const modalRef = useRef(null);
  useFocusTrap(modalRef, modalKey !== null);

  // Continuity instead of a hard cut: the hero scan button becomes the scan
  // heading (both carry view-transition-name: scan-cta). Falls back to a
  // normal navigation where the View Transition API is unavailable.
  function startHeroScan(e) {
    e.preventDefault();
    const value = cleanDomainInput(heroDomain);
    if (!value) {
      setHeroError("Enter your domain to scan it.");
      return;
    }
    setHeroError(null);
    const target = `/scan?domain=${encodeURIComponent(value)}`;
    if (!document.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      navigate(target);
      return;
    }
    document.startViewTransition(() => {
      flushSync(() => navigate(target));
    });
  }

  async function submitWaitlist(e) {
    e.preventDefault();
    if (waitlistState.busy) return;
    setWaitlistState({ busy: true, error: null, field: null, done: false });
    try {
      const res = await fetch("/api/monitoring", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: waitlist.name,
          domain: waitlist.domain,
          email: waitlist.email,
          plan: waitlist.plan,
          billing: waitlist.billing,
          ...(waitlist.website ? { website: waitlist.website } : {}),
          ...(getRef() ? { ref: getRef() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setWaitlistState({ busy: false, error: data.error || "Could not join the waitlist. Try again.", field: data.field || null, done: false });
        return;
      }
      setWaitlistState({ busy: false, error: null, field: null, done: true });
      setWaitlist((w) => ({ ...EMPTY_WAITLIST, plan: w.plan, billing: w.billing }));
    } catch {
      setWaitlistState({ busy: false, error: "Network error - the waitlist could not be reached.", field: null, done: false });
    }
  }

  function openWaitlist(planId, opener) {
    setWaitlist((w) => ({
      ...w,
      plan: planId === "elite" || planId === "essential" ? planId : "not-sure",
      billing: annual ? "annual" : "monthly",
      website: "",
    }));
    setWaitlistState({ busy: false, error: null, field: null, done: false });
    openModal("monitoring", opener);
  }

  return (
    <div ref={rootRef} className="marketing-page">
      <a className="skip-link" href="#main">Skip to content</a>

      {/* ============ HEADER ============ */}
      <header className="site-header" id="site-header">
        <div className="container header-inner">
          <a className="brand" href="#hero" aria-label="Kernveil home">
            <BrandMark />
            <span className="brand-name">Kernveil</span>
          </a>

          <nav className="nav-desktop" aria-label="Primary">
            <a href="#how-it-works" className="nav-link">How it works</a>
            <a href="#self-scan" className="nav-link">Self-scan</a>
            <a href="#pricing" className="nav-link">Pricing</a>
            <a href="#faq" className="nav-link">FAQ</a>
            <Link className="nav-link" to="/demo-entry">Demo</Link>
          </nav>

          <div className="header-actions">
            <Link className="btn btn-primary btn-sm" to="/scan">
              Free scan
            </Link>
            <button
              className="mobile-toggle"
              id="mobile-toggle"
              type="button"
              aria-label={mobileOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileOpen}
              aria-controls="mobile-menu"
              onClick={() => setMobileOpen((v) => !v)}
            >
              <span></span><span></span><span></span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile menu */}
      {mobileOpen && (
        <div className={`mobile-menu${mobileOpen ? " is-open" : ""}`} id="mobile-menu">
          <nav className="mobile-menu-nav" aria-label="Mobile">
            <a href="#how-it-works" className="mm-link" onClick={() => setMobileOpen(false)}>How it works</a>
            <a href="#self-scan" className="mm-link" onClick={() => setMobileOpen(false)}>Self-scan</a>
            <a href="#pricing" className="mm-link" onClick={() => setMobileOpen(false)}>Pricing</a>
            <a href="#faq" className="mm-link" onClick={() => setMobileOpen(false)}>FAQ</a>
            <Link className="mm-link" to="/demo-entry" onClick={() => setMobileOpen(false)}>Demo</Link>
          </nav>
          <div className="mobile-menu-actions">
            <Link className="btn btn-primary" to="/scan" onClick={() => setMobileOpen(false)}>
              Check if your site is secure
            </Link>
          </div>
        </div>
      )}

      <main id="main">
        {/* ============ HERO ============ */}
        <section className="hero" id="hero">
          <div className="hero-bg" data-hero-bg aria-hidden="true">
            <div className="hero-grid" aria-hidden="true"></div>
            <div className="hero-scanline" aria-hidden="true"></div>
            <div className="grain" aria-hidden="true"></div>
          </div>

          <div className="container hero-inner">
            <div className="hero-copy" data-hero-copy>
              <h1 className="hero-title">
                <span className="line" data-hero-line>See what your website exposes.</span>
                <span className="line line-accent" data-hero-line>Fix what matters first.</span>
              </h1>
              <p className="hero-sub" data-hero-sub>
                Most sites leak something - especially the ones shipped fast. Kernveil runs
                real checks against your domain (HTTPS, security headers, email authentication,
                exposed files), explains each finding in plain English, and tells you what to
                fix first.
              </p>
              <div className="hero-cta" data-hero-cta>
                <form className="hero-scan" onSubmit={startHeroScan} noValidate>
                  <label className="hero-scan-label mono" htmlFor="hero-domain">Your domain</label>
                  <div className="hero-scan-row">
                    <input
                      id="hero-domain"
                      className="hero-scan-input"
                      type="text"
                      inputMode="url"
                      placeholder="yourdomain.com"
                      value={heroDomain}
                      onChange={(e) => { setHeroDomain(e.target.value); setHeroError(null); }}
                      autoComplete="url"
                      spellCheck="false"
                      aria-invalid={heroError ? true : undefined}
                      aria-describedby={heroError ? "hero-scan-error" : undefined}
                    />
                    <button className="btn btn-primary btn-lg hero-scan-btn" type="submit" data-magnetic>
                      Scan my site
                      <ArrowIcon />
                    </button>
                  </div>
                  {heroError && (
                    <p className="hero-scan-error" id="hero-scan-error" role="alert">{heroError}</p>
                  )}
                </form>
                <div className="hero-cta-side">
                  <Link className="hero-demo-link" to="/demo-entry">
                    or explore the demo
                  </Link>
                  <p className="hero-trust mono">
                    No tracking <span aria-hidden="true">·</span> One-time codes{" "}
                    <span aria-hidden="true">·</span> No passwords stored
                  </p>
                </div>
              </div>
              <p className="hero-note" data-hero-note>
                Free scan of your own domain. No account, no signup.
              </p>
              <ul className="hero-meta mono">
                <li>Live DNS + HTTP</li>
                <li>Evidence per check</li>
                <li>Plain-English report</li>
              </ul>
            </div>
          </div>

          <div className="hero-ledger mono">
            <span className="hero-ledger-label">Checks run</span>
            <ul className="hero-ledger-list">
              <li>TLS / HTTPS</li>
              <li>Certificate</li>
              <li>Security headers</li>
              <li>SPF / DKIM / DMARC</li>
              <li>DNSSEC / CAA</li>
              <li>security.txt</li>
              <li>Exposed files</li>
            </ul>
          </div>
        </section>

        {/* ============ HOW IT WORKS ============ */}
        <section className="howitsworks" id="how-it-works">
          <div className="container">
            <div className="section-head center" data-reveal>
              <span className="eyebrow">How it works</span>
              <h2 className="section-title">From your domain to a clear report</h2>
              <p className="section-lede">No account, no install, no security team required.</p>
            </div>

            <div className="steps" data-steps>
              <div className="step-track" aria-hidden="true"><div className="step-track-fill" data-step-fill></div></div>

              {STEPS.map((step) => (
                <article className="step" data-step={step.num} key={step.num}>
                  <div className="step-num" aria-hidden="true">{step.num}</div>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                  <ul className="step-list">
                    {step.list.map((item) => (
                      <li key={item.text}>
                        <span className={`step-mark${item.done ? " is-done" : ""}`} aria-hidden="true">
                          {item.done ? "✓" : "·"}
                        </span>
                        {item.text}
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ============ SELF-SCAN PROOF ============ */}
        <section className="self-scan" id="self-scan">
          <div className="container">
            <div className="section-head" data-reveal>
              <span className="eyebrow">Our own site, scanned</span>
              <h2 className="section-title">We ran Kernveil on Kernveil.</h2>
              <p className="section-lede">
                No fictional demo data: this is the real result for {SELF_SCAN.host}, captured{" "}
                {CAPTURED_LABEL} with the same scanner the free scan uses. We publish it with the
                issues still open, because that is what an honest security check looks like.
              </p>
            </div>

            <article className="self-card" data-reveal>
              <header className="self-head">
                <div className="self-score">
                  <span className="self-grade" data-grade={SELF_SCAN.grade} aria-hidden="true">{SELF_SCAN.grade}</span>
                  <div className="self-score-meta">
                    <strong className="mono">{SELF_SCAN.host}</strong>
                    <span>
                      {SELF_SCAN.score}/100 · {SELF_ISSUES} issues · captured {CAPTURED_LABEL}
                    </span>
                  </div>
                </div>
                <Link className="btn btn-secondary btn-sm" to="/scan">
                  Scan your own domain
                  <ArrowIcon />
                </Link>
              </header>

              <ul className="self-checks">
                {SELF_SCAN.checks.map((c) => {
                  const meta = CHECK_META[c.status] || CHECK_META.unknown;
                  return (
                    <li className="self-check" data-status={c.status} key={c.rule}>
                      <span className={`sev ${meta.sev}`}>{meta.label}</span>
                      <div className="self-check-body">
                        <strong>{c.title}</strong>
                        <p>{c.summary}</p>
                        {c.evidence && c.evidence.length > 0 && (
                          <p className="self-evidence mono">
                            {c.evidence.map((ev) => `${ev.key}: ${ev.value}`).join(" · ")}
                          </p>
                        )}
                        {c.fix && <p className="self-fix"><strong>Fix:</strong> {c.fix}</p>}
                      </div>
                    </li>
                  );
                })}
              </ul>

              <p className="self-foot mono">
                Same scanner as the free scan. Grade is weighted by severity, so one failing check can matter more than several warnings.
              </p>
            </article>
          </div>
        </section>

        {/* ============ FREE SCAN ============ */}
        <section className="scan-promo" id="free-scan">
          <div className="container">
            <div className="scan-promo-inner" data-reveal>
              <div className="scan-promo-copy">
                <span className="eyebrow neutral">Free tool</span>
                <h2 className="scan-promo-title">Run a real scan of your own domain.</h2>
                <p className="scan-promo-sub">
                  Not a sample report. We check your live domain for the misconfigurations
                  attackers actually use: missing HTTPS enforcement, absent security headers,
                  broken email authentication, and publicly exposed files. It takes a few
                  seconds and needs no account.
                </p>
                <ul className="scan-promo-list">
                  <li>Real DNS and HTTP checks, not generated noise</li>
                  <li>Every check, with the exact record we found</li>
                  <li>Plain-English fixes for everything that fails</li>
                </ul>
                <div className="scan-promo-actions">
                  <Link className="btn btn-primary btn-lg" to="/scan" data-magnetic>
                    Check if your site is secure
                    <ArrowIcon />
                  </Link>
                  <span className="scan-promo-note mono">Free · no signup</span>
                </div>
              </div>
              <div className="scan-promo-sample" aria-hidden="true">
                <div className="term-head">
                  <span className="term-title mono">kernveil scan {SELF_SCAN.host}</span>
                  <span className="term-meta mono">real result</span>
                </div>
                <div className="term-body mono">
                  <p><span className="term-ok">ok</span> https + certificate <span className="term-meta">enforced</span></p>
                  <p><span className="term-ok">ok</span> security headers <span className="term-meta">all present</span></p>
                  <p><span className="term-warn">warn</span> email authentication <span className="term-meta">SPF, DMARC missing</span></p>
                  <p><span className="term-warn">warn</span> DNS hygiene <span className="term-meta">DNSSEC, CAA missing</span></p>
                  <p className="term-sum"><span className="term-cursor"></span>{SELF_SCAN.grade} · {SELF_SCAN.score}/100 · {SELF_ISSUES} issues - see the full self-scan above</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ============ SAFEGUARDS ============ */}
        <section className="safeguards" id="safeguards" aria-labelledby="safeguards-title">
          <div className="container">
            <div className="section-head" data-reveal>
              <span className="eyebrow">Safeguards</span>
              <h2 className="section-title" id="safeguards-title">
                Careful by default,
                <span className="sg-title-accent">quiet by design.</span>
              </h2>
              <p className="section-lede">
                Kernveil is a security product, so we hold ourselves to the same standard we check
                for you. Here is what that means in practice. No fine print required.
              </p>
            </div>

            <div
              className={`sg-strip-wrap${stripEdges.left ? " fade-left" : ""}${stripEdges.right ? " fade-right" : ""}`}
              data-reveal
            >
              <ul
                className="sg-strip"
                ref={stripRef}
                tabIndex={0}
                aria-label="Security safeguards"
                onPointerDown={onStripPointerDown}
                onPointerMove={onStripPointerMove}
                onPointerUp={endStripDrag}
                onPointerCancel={endStripDrag}
              >
                {SAFEGUARDS.map((item) => (
                  <li className="sg-chip" key={item.title}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d={item.path} />
                    </svg>
                    <span className="sg-chip-title">{item.title}</span>
                    <span className="sg-chip-note">{item.note}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="sg-actions" data-reveal>
              <button className="btn btn-secondary" type="button" onClick={(e) => openModal("privacy", e.currentTarget)}>
                Read the privacy policy
              </button>
              <Link className="sg-scan-link" to="/scan">Or run the free scan</Link>
            </div>
          </div>
        </section>

        {/* ============ PRICING ============ */}
        <section className="pricing" id="pricing" aria-labelledby="pricing-title">
          <div className="container">
            <div className="section-head" data-reveal>
              <span className="eyebrow">Plans</span>
              <h2 className="section-title" id="pricing-title">
                Free to check. Cheap to keep watching.
              </h2>
              <p className="section-lede">
                The standard scan is free and unlimited. Paid plans add monitoring of your
                domain - we re-scan and email you when something changes - plus a weekly
                allowance of deep scans.
              </p>
            </div>

            <div className="pricing-toggle-wrap" data-reveal>
              <div className="pricing-toggle" role="group" aria-label="Billing period">
                <button
                  type="button"
                  className="pricing-toggle-opt"
                  aria-pressed={!annual}
                  data-active={!annual}
                  onClick={() => setAnnual(false)}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  className="pricing-toggle-opt"
                  aria-pressed={annual}
                  data-active={annual}
                  onClick={() => setAnnual(true)}
                >
                  Annual
                  <span className="toggle-save">2 months free</span>
                </button>
              </div>
            </div>

            <div className="plan-grid plan-grid-3" data-reveal>
              {PLANS.map((p) => (
                <article className={`plan-card${p.featured ? " is-featured" : ""}`} key={p.id}>
                  <header className="plan-head">
                    <h3 className="plan-name">{p.name}</h3>
                    {p.featured && <span className="plan-tag">Deepest</span>}
                  </header>
                  <p className="plan-blurb">{p.blurb}</p>
                  <p className="plan-price">
                    <span className="plan-amount">{p.monthly === 0 ? "₹0" : `₹${annual ? p.monthly * 10 : p.monthly}`}</span>
                    <span className="plan-period">{p.monthly === 0 ? "forever" : annual ? "/ year" : "/ month"}</span>
                  </p>
                  {p.monthly > 0 && annual && (
                    <p className="plan-equiv mono">≈ ₹{Math.round((p.monthly * 10) / 12)}/month billed yearly</p>
                  )}
                  <ul className="plan-list">
                    {p.features.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                  {p.monthly === 0 ? (
                    <Link className="btn plan-cta btn-secondary" to="/scan">
                      Scan free
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className={`btn plan-cta ${p.featured ? "btn-primary" : "btn-secondary"}`}
                      onClick={(e) => openWaitlist(p.id, e.currentTarget)}
                    >
                      Join the waitlist
                    </button>
                  )}
                </article>
              ))}
            </div>

            <p className="plan-note mono" data-reveal>
              Prices in INR. Monitoring is in private beta: paid plans are waitlist-only and nothing is charged until your slot opens. Deep-scan allowances reset every 7 days.
            </p>
          </div>
        </section>

        {/* ============ FAQ ============ */}
        <section className="faq" id="faq" aria-labelledby="faq-title">
          <div className="container faq-inner">
            <div className="section-head" data-reveal>
              <span className="eyebrow">FAQ</span>
              <h2 className="section-title" id="faq-title">Questions worth asking</h2>
              <p className="why-now">
                <span className="why-now-tag mono">Why now</span>
                Forbes, March 2026:{" "}
                <a href={FORBES_URL} target="_blank" rel="noopener noreferrer">
                  “Vibe Coding Has A Massive Security Problem.”
                </a>{" "}
                Apps ship faster than they are checked - a scan takes seconds.
              </p>
            </div>

            <div className="faq-list" data-reveal>
              {FAQ.map((item) => (
                <details className="faq-item" key={item.q}>
                  <summary>
                    <span>{item.q}</span>
                    <span className="faq-plus" aria-hidden="true">+</span>
                  </summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* ============ FINAL CTA ============ */}
        <section className="final-cta" id="cta">
          <div className="grain" aria-hidden="true"></div>
          <div className="container">
            <div className="final-cta-inner" data-reveal>
              <h2 className="final-cta-title">Know what matters before it becomes a problem.</h2>
              <p className="final-cta-sub">
                Run the free scan and get a plain-English report on your own domain in seconds.
              </p>
              <div className="final-cta-actions">
                <Link className="btn btn-primary btn-lg" to="/scan" data-magnetic>
                  Check if your site is secure
                  <ArrowIcon />
                </Link>
              </div>
              <p className="final-cta-note mono">Free · no signup</p>
            </div>
          </div>
        </section>
      </main>

      {/* ============ FOOTER ============ */}
      <footer className="site-footer" id="site-footer">
        <div className="container footer-inner">
          <div className="footer-brand">
            <a className="brand" href="#hero" aria-label="Kernveil home">
              <BrandMark />
              <span className="brand-name">Kernveil</span>
            </a>
            <p className="footer-mission">
              Kernveil exists to make strong, continuous security understandable and attainable
              for every company, not just those with a security team.
            </p>
          </div>

          <nav className="footer-col" aria-label="Product">
            <span className="footer-col-title">Product</span>
            <a href="#how-it-works">How it works</a>
            <a href="#self-scan">Self-scan</a>
            <a href="#safeguards">Safeguards</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
            <Link to="/scan">Free scan</Link>
          </nav>

          <nav className="footer-col" aria-label="Explore">
            <span className="footer-col-title">Explore</span>
            <Link to="/demo">Overview demo</Link>
            <Link to="/demo-assets">Assets demo</Link>
            <Link to="/demo-findings">Findings demo</Link>
            <Link to="/demo-connectors">Connectors demo</Link>
          </nav>

          <nav className="footer-col" aria-label="Company">
            <span className="footer-col-title">Company</span>
            <button className="footer-link-btn" type="button" onClick={(e) => openModal("contact", e.currentTarget)}>Contact</button>
            <button className="footer-link-btn" type="button" onClick={(e) => openModal("privacy", e.currentTarget)}>Privacy</button>
            <button className="footer-link-btn" type="button" onClick={(e) => openModal("terms", e.currentTarget)}>Terms</button>
          </nav>
        </div>

        <div className="container footer-bottom">
          <p>© 2026 Kernveil. All rights reserved.</p>
        </div>
      </footer>

      {/* ============ MODALS (contact / legal / monitoring) ============ */}
      {modalKey && (
        <>
          <div className="modal-backdrop is-open" id="modalBackdrop" onClick={closeModal}></div>
          <div className="modal is-open" id="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" ref={modalRef}>
            <button className="modal-close" id="modalClose" type="button" aria-label="Close dialog" onClick={closeModal}>
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
            </button>
            <div className="modal-body">
              <ModalContent
                key={modalKey}
                modalKey={modalKey}
                onClose={closeModal}
                waitlist={waitlist}
                setWaitlist={setWaitlist}
                waitlistState={waitlistState}
                onSubmit={submitWaitlist}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );

  function openModal(key, opener) {
    lastFocus.current = opener;
    setModalKey(key);
  }

  function closeModal() {
    setModalKey(null);
    if (lastFocus.current) lastFocus.current.focus({ preventScroll: true });
  }
}

const MODAL_CONTENT = {
  contact: {
    label: "Contact",
    title: "Talk to the people who built it.",
    body: "The free scan works today. Paid plans and monitoring are set up by hand while online checkout is being built - email playnav.yt@gmail.com with the plan you want and we will send the invoice and onboarding details. The interactive product preview is also open if you want to explore first.",
  },
  privacy: {
    label: "Privacy",
    title: "Privacy",
    body: "The demo stores nothing: its data is seeded and lives in your browser. If you run a free scan, we use the email you submit only to send your report and to follow up about that scan. We never sell or share it. Your address and the scan report are stored on our side so we can answer follow-ups; reply to any email we send you to have your address deleted. The verification cookie holds a signed, 10-minute code and nothing else, and there are no tracking cookies. Email delivery is handled by our mail provider.",
  },
  terms: {
    label: "Terms",
    title: "Terms of use",
    body: "The interactive product preview shows fictional example data for illustration. The free scan is an automated, best-effort check of publicly reachable configuration. It is not a professional security assessment and should not be the basis for a security decision. Only scan domains you own or are authorised to test. Reports are provided as-is, without warranty.",
  },
};

function ModalContent({ modalKey, onClose, waitlist, setWaitlist, waitlistState, onSubmit }) {
  if (modalKey === "monitoring") {
    return (
      <>
        <span className="badge badge-teal"><span className="dot"></span>Monitoring</span>
        <h3 id="modal-title">Get monitoring when it opens.</h3>
        {waitlistState.done ? (
          <div className="waitlist-done" role="status">
            <p>You are on the list.</p>
            <p className="waitlist-done-sub">
              We will email you when your monitoring slot opens. Nothing is charged until then.
            </p>
            <button className="btn btn-secondary" type="button" onClick={onClose}>
              Back to the site
            </button>
          </div>
        ) : (
          <form className="waitlist-form" onSubmit={onSubmit} noValidate>
            <p className="waitlist-lede">
              Monitoring is in private beta. Leave your details and we will write to you when a
              slot opens - no charge, no account.
            </p>
            <div className="field">
              <label htmlFor="wl-name">Name</label>
              <input
                id="wl-name"
                type="text"
                value={waitlist.name}
                onChange={(e) => setWaitlist((w) => ({ ...w, name: e.target.value }))}
                autoComplete="name"
                required
                aria-invalid={waitlistState.field === "name" || undefined}
              />
            </div>
            <div className="field">
              <label htmlFor="wl-domain">Domain to watch</label>
              <input
                id="wl-domain"
                type="text"
                inputMode="url"
                placeholder="example.com"
                value={waitlist.domain}
                onChange={(e) => setWaitlist((w) => ({ ...w, domain: e.target.value }))}
                autoComplete="url"
                spellCheck="false"
                required
                aria-invalid={waitlistState.field === "domain" || undefined}
              />
            </div>
            <div className="field">
              <label htmlFor="wl-email">Email</label>
              <input
                id="wl-email"
                type="email"
                placeholder="you@company.com"
                value={waitlist.email}
                onChange={(e) => setWaitlist((w) => ({ ...w, email: e.target.value }))}
                autoComplete="email"
                required
                aria-invalid={waitlistState.field === "email" || undefined}
              />
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="wl-plan">Plan</label>
                <select
                  id="wl-plan"
                  value={waitlist.plan}
                  onChange={(e) => setWaitlist((w) => ({ ...w, plan: e.target.value }))}
                >
                  <option value="essential">Essential - ₹299/mo</option>
                  <option value="elite">Elite - ₹499/mo</option>
                  <option value="not-sure">Not sure yet</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="wl-billing">Billing</label>
                <select
                  id="wl-billing"
                  value={waitlist.billing}
                  onChange={(e) => setWaitlist((w) => ({ ...w, billing: e.target.value }))}
                >
                  <option value="monthly">Monthly</option>
                  <option value="annual">Annual (2 months free)</option>
                </select>
              </div>
            </div>
            <div className="waitlist-trap" aria-hidden="true">
              <label htmlFor="wl-website">Website</label>
              <input
                id="wl-website"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={waitlist.website}
                onChange={(e) => setWaitlist((w) => ({ ...w, website: e.target.value }))}
              />
            </div>
            {waitlistState.error && (
              <p className="waitlist-error" role="alert">{waitlistState.error}</p>
            )}
            <div className="modal-actions">
              <button className="btn btn-primary" type="submit" disabled={waitlistState.busy}>
                {waitlistState.busy ? "Joining…" : "Join the waitlist"}
              </button>
              <button className="btn btn-secondary" type="button" onClick={onClose}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </>
    );
  }

  const c = MODAL_CONTENT[modalKey] || MODAL_CONTENT.terms;
  return (
    <>
      <span className="badge badge-teal"><span className="dot"></span>{c.label}</span>
      <h3 id="modal-title">{c.title}</h3>
      <p>{c.body}</p>
      <div className="modal-actions">
        <button className="btn btn-secondary" type="button" onClick={onClose}>
          Back to the site
        </button>
      </div>
    </>
  );
}

/**
 * Keeps keyboard focus inside an open dialog: Tab cycles through the
 * dialog's own controls, Shift+Tab wraps backwards, and focus starts on
 * the first control instead of the page behind it.
 */
function useFocusTrap(ref, active) {
  useEffect(() => {
    if (!active || !ref.current) return;
    const node = ref.current;
    const selector = [
      "a[href]",
      "button:not([disabled])",
      "input:not([disabled]):not([type='hidden'])",
      "select:not([disabled])",
      "textarea:not([disabled])",
      "[tabindex]:not([tabindex='-1'])",
    ].join(",");

    const visible = () =>
      Array.from(node.querySelectorAll(selector)).filter(
        (el) => !el.closest("[aria-hidden='true']") && (el.offsetWidth > 0 || el.offsetHeight > 0 || el === document.activeElement)
      );

    const first = visible()[0];
    (first || node).focus({ preventScroll: true });

    const onKey = (e) => {
      if (e.key !== "Tab") return;
      const items = visible();
      if (!items.length) return;
      const firstEl = items[0];
      const lastEl = items[items.length - 1];
      const current = document.activeElement;
      if (e.shiftKey && (current === firstEl || !node.contains(current))) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && (current === lastEl || !node.contains(current))) {
        e.preventDefault();
        firstEl.focus();
      }
    };

    node.addEventListener("keydown", onKey);
    return () => node.removeEventListener("keydown", onKey);
  }, [ref, active]);
}
