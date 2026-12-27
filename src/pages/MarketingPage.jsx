import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { BrandMark, ArrowIcon } from "../components/Icons.jsx";
import { useMarketingFx } from "../hooks/useMarketingFx.js";
import { useSmoothScroll, getLenis } from "../hooks/useSmoothScroll.js";
import ScanRouteStage from "../components/ScanRouteStage.jsx";
import HeaderWallLab from "../components/HeaderWallLab.jsx";
import HeroCli from "../components/HeroCli.jsx";
import ExplainStory from "../components/ExplainStory.jsx";
import MockSite from "../components/MockSite.jsx";
import ThemeToggle from "../components/ThemeToggle.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";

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

/* The scroll-lit statement between the proof strip and the scan route.
   Each word is its own span so GSAP can scrub opacity word-by-word. */
const MANIFESTO_WORDS = [
  ..."Every website is a ".split(" ").filter(Boolean).map((t) => ({ t })),
  { t: "little", accent: true },
  { t: "house.", accent: true },
  ..."We knock on the door and check that it is locked. We try the windows and look for a ".split(" ").filter(Boolean).map((t) => ({ t })),
  { t: "key", accent: true },
  { t: "under", accent: true },
  { t: "the", accent: true },
  { t: "mat.", accent: true },
  ..."Then we tell you exactly what to ".split(" ").filter(Boolean).map((t) => ({ t })),
  { t: "fix", accent: true },
  { t: "first.", accent: true },
];

/* Kept in sync with api/_lib/plans.js - the server is the source of truth for
   the actual allowance; this list is only what the page shows. */
const PLANS = [
  { id: "free", name: "Free", price: 0, deep: 2 },
  { id: "essential", name: "Essential", price: 299, deep: 7, featured: true },
  { id: "premium", name: "Premium", price: 399, deep: 25 },
  { id: "elite", name: "Elite", price: 499, deep: 50 },
];

/* ============================================================
   MarketingPage
   ============================================================ */
export default function MarketingPage() {
  usePageMeta(
    "kernscan - Free website security scan for founders",
    "Run a free, real security scan on your domain: HTTPS, security headers, email authentication (SPF, DKIM, DMARC) and exposed files. Plain-English findings and what to fix first. No signup."
  );
  const rootRef = useRef(null);
  const navigate = useNavigate();
  const [modalKey, setModalKey] = useState(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [quickDomain, setQuickDomain] = useState("");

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
  useSmoothScroll();

  const onQuickScan = (e) => {
    e.preventDefault();
    const domain = quickDomain.trim();
    if (!domain) return;
    navigate(`/scan?domain=${encodeURIComponent(domain)}`);
  };

  useEffect(() => {
    const open = modalKey !== null || mobileOpen;
    const lenis = getLenis();
    if (open) {
      document.documentElement.classList.add("no-scroll");
      lenis?.stop();
    } else {
      document.documentElement.classList.remove("no-scroll");
      lenis?.start();
    }
    return () => {
      document.documentElement.classList.remove("no-scroll");
      getLenis()?.start();
    };
  }, [modalKey, mobileOpen]);

  useEffect(() => {
    if (!modalKey && !mobileOpen) return;
    const onKey = (e) => {
      if (e.key === "Escape") {
        if (modalKey) setModalKey(null);
        if (mobileOpen) setMobileOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalKey, mobileOpen]);

  const lastFocus = useRef(null);
  const modalRef = useRef(null);

  // Dialog a11y: focus moves into the modal on open, Tab cycles inside it,
  // and focus returns to the opener on close (see closeModal).
  useEffect(() => {
    if (!modalKey) return;
    const el = modalRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    const onKey = (e) => {
      if (e.key !== "Tab") return;
      const focusables = el.querySelectorAll(
        'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  }, [modalKey]);

  return (
    <div ref={rootRef} className="marketing-page">
      <a className="skip-link" href="#main">Skip to content</a>

      {/* ============ HEADER ============ */}
      <header className="site-header" id="site-header">
        <div className="container header-inner">
          <a className="brand" href="#hero" aria-label="kernscan home">
            <BrandMark />
            <span className="brand-name">kernscan</span>
          </a>

          <nav className="nav-desktop" aria-label="Primary">
            <a href="#how-it-works" className="nav-link">How it works</a>
            <a href="#example-finding" className="nav-link">Example report</a>
            <a href="#pricing" className="nav-link">Pricing</a>
            <Link className="nav-link" to="/demo-entry">Demo</Link>
            <Link className="nav-link" to="/about">About</Link>
            <Link className="nav-link" to="/login">Log in</Link>
          </nav>

          <div className="header-actions">
            <ThemeToggle />
            <Link className="btn btn-secondary btn-sm header-signup" to="/register">
              Sign up
            </Link>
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
            <a href="#example-finding" className="mm-link" onClick={() => setMobileOpen(false)}>Example report</a>
            <a href="#pricing" className="mm-link" onClick={() => setMobileOpen(false)}>Pricing</a>
            <Link className="mm-link" to="/demo-entry" onClick={() => setMobileOpen(false)}>Demo</Link>
            <Link className="mm-link" to="/about" onClick={() => setMobileOpen(false)}>About</Link>
            <Link className="mm-link" to="/login" onClick={() => setMobileOpen(false)}>Log in</Link>
            <Link className="mm-link" to="/register" onClick={() => setMobileOpen(false)}>Create account</Link>
          </nav>
          <div className="mobile-menu-actions">
            <Link className="btn btn-primary" to="/scan" onClick={() => setMobileOpen(false)}>
              Check my website
            </Link>
          </div>
        </div>
      )}

      <main id="main">
        {/* ============ HERO ============ */}
        <section className="hero" id="hero">
          <div className="hero-bg" data-hero-bg aria-hidden="true">
            <div className="grain" aria-hidden="true"></div>
          </div>

          <div className="hero-type" aria-hidden="false">
            <h1 className="hero-title">
              <span className="line" data-hero-line>Your website</span>
              <span className="line" data-hero-line>might have a</span>
              <span className="line" data-hero-line><span className="line-accent">weak spot.</span></span>
              <span className="line" data-hero-line>Find it first.</span>
            </h1>
          </div>

          <div className="container hero-inner">
            <div className="hero-copy" data-hero-copy>
              <p className="hero-sub" data-hero-sub>
                See potential security issues before they cost you customers, and know
                what to fix next.
              </p>
              <form className="hero-domain-form" onSubmit={onQuickScan} data-hero-cta>
                <label className="hero-domain-label" htmlFor="hero-domain">Domain to scan</label>
                <div className="hero-domain-row">
                  <input
                    id="hero-domain"
                    className="hero-domain-input"
                    type="text"
                    inputMode="url"
                    name="domain"
                    autoComplete="url"
                    spellCheck="false"
                    placeholder="example.com"
                    value={quickDomain}
                    onChange={(e) => setQuickDomain(e.target.value)}
                    required
                  />
                  <button className="hero-domain-submit" type="submit">
                    Check my website <ArrowIcon />
                  </button>
                </div>
                <p className="hero-domain-note">11 standard checks. Free, no account.</p>
              </form>
              <div className="hero-domain-badge">
                <span className="badge badge-teal">Free � no signup</span>
              </div>
              <div className="hero-links" data-hero-note>
                <Link className="hero-demo-link" to="/demo-entry">
                  Explore the sample workspace
                </Link>
                <button
                  className="hero-explain-btn"
                  type="button"
                  onClick={(e) => openModal("explain", e.currentTarget)}
                >
                  <span className="hero-explain-play" aria-hidden="true">&#9654;</span>
                  Explain <span className="hero-explain-sub">like I&apos;m 5</span>
                </button>
              </div>
              <HeroCli />
            </div>

            <aside className="hero-sample" aria-label="Example: a mock website being scanned">
              <p className="hero-sample-label">Example</p>
              <MockSite stage="next" />
            </aside>
          </div>

          <div className="hero-ledger mono">
            <span className="hero-ledger-label">Checks run</span>
            <div className="hero-marquee">
              <ul className="hero-ledger-list">
                <li>TLS / HTTPS</li><li>Certificate</li><li>Security headers</li><li>SPF / DKIM / DMARC</li><li>DNSSEC / CAA</li><li>security.txt</li><li>Exposed files</li>
              </ul>
              <ul className="hero-ledger-list" aria-hidden="true">
                <li>TLS / HTTPS</li><li>Certificate</li><li>Security headers</li><li>SPF / DKIM / DMARC</li><li>DNSSEC / CAA</li><li>security.txt</li><li>Exposed files</li>
              </ul>
            </div>
          </div>
        </section>

        {/* ============ BY THE NUMBERS ============ */}
        <section className="proof-strip" aria-label="kernscan by the numbers">
          <div className="container proof-grid">
            <div className="proof-item"><strong>11</strong><span>checks in a standard scan</span></div>
            <div className="proof-item"><strong>17</strong><span>checks in deep mode</span></div>
            <div className="proof-item"><strong>0</strong><span>signups or cards required</span></div>
            <div className="proof-item"><strong>3</strong><span>ways in: web, Node CLI, Python CLI</span></div>
          </div>
        </section>

        {/* ============ MANIFESTO - scroll-lit typography ============ */}
        <section className="manifesto" aria-label="What kernscan does, in plain words">
          <div className="manifesto-sticky">
            <div className="container">
              <div className="manifesto-head">
                <span className="eyebrow">In plain words</span>
                <span className="manifesto-count" aria-hidden="true">Scroll to read &darr;</span>
              </div>
              <p className="manifesto-text">
                {MANIFESTO_WORDS.map((w, i) => (
                  <span key={i} className={`m-word${w.accent ? " m-accent" : ""}`}>
                    {w.t}{" "}
                  </span>
                ))}
              </p>
              <div className="manifesto-cta">
                <button
                  className="hero-explain-btn"
                  type="button"
                  onClick={(e) => openModal("explain", e.currentTarget)}
                >
                  <span className="hero-explain-play" aria-hidden="true">&#9654;</span>
                  See it <span className="hero-explain-sub">like I&apos;m 5</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* ============ HOW IT WORKS ============ */}
        <section className="howitsworks" id="how-it-works">
          <ScanRouteStage />
        </section>

        {/* ============ HEADER WALL LAB ============ */}
        <HeaderWallLab />

        {/* ============ EXAMPLE FINDING ============ */}
        <section className="example-finding" id="example-finding">
          <div className="container">
            <div className="section-head" data-reveal>
              <span className="eyebrow">A real finding, explained</span>
              <h2 className="section-title">Findings you can actually understand</h2>
              <p className="section-lede">
                Every finding is written for a founder or generalist first, not for a dedicated
                security team. Here is an example from the demo workspace.
              </p>
            </div>

            <div className="ef-card" data-reveal>
              <header className="ef-head">
                <div className="ef-title-wrap">
                  <div className="ef-sev"><span className="sev sev-critical">Critical</span><span className="badge badge-orange">Open</span></div>
                  <h3 className="ef-title">Publicly exposed storage resource</h3>
                  <p className="ef-asset mono">Affected asset · prod-web-01 · us-east-1 / acme-retail-primary</p>
                </div>
                <Link className="btn btn-secondary btn-sm" to="/demo-finding?id=publicly-exposed-storage">
                  Open in demo
                  <ArrowIcon />
                </Link>
              </header>

              <div className="ef-body">
                <div className="ef-columns">
                  <div className="ef-detected">
                    <h4>What was detected</h4>
                    <p>The storage resource <code className="mono">acme-retail-primary</code> allows public read access. Its access-control list grants access to <code className="mono">AllUsers</code>, and the resource is reachable from the internet.</p>
                  </div>
                  <div className="ef-impact">
                    <h4>Why it matters</h4>
                    <p>This resource contains backup data for customer orders. Anyone with internet access could read it. There is no evidence the data has been accessed, but the exposure is open right now.</p>
                  </div>
                  <div className="ef-next">
                    <h4>Recommended next step</h4>
                    <p>Restrict the access-control list to the application role that owns the resource, verify the change, then re-check for public access.</p>
                  </div>
                </div>

                <div className="ef-evidence">
                  <h4>Evidence</h4>
                  <div className="evidence-block mono">
                    <span className="evidence-loc">ACL</span>
                    <code>urn:acme:storage:acme-retail-primary</code>
                    <span className="evidence-grant"><i className="gr-dot" style={{"--c": "var(--red)"}}></i> AllUsers:READ</span>
                  </div>
                  <div className="evidence-meta">
                    <span>First detected <b className="mono">Aug 28, 2026</b></span>
                    <span>Last checked <b className="mono">2 minutes ago</b></span>
                  </div>
                </div>
              </div>
            </div>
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
                    Check my website
                    <ArrowIcon />
                  </Link>
                  <span className="scan-promo-note mono">Free · no signup</span>
                </div>
              </div>
              <div className="scan-promo-sample" aria-hidden="true">
                <div className="term-head">
                  <span className="term-title mono">kernscan scan yourdomain.com</span>
                  <span className="term-meta mono">11 checks</span>
                </div>
                <div className="term-body mono">
                  <p><span className="term-ok">ok</span> https + certificate <span className="term-meta">A</span></p>
                  <p><span className="term-ok">ok</span> security headers <span className="term-meta">4 of 6</span></p>
                  <p><span className="term-warn">warn</span> email authentication <span className="term-meta">SPF missing</span></p>
                  <p><span className="term-bad">fail</span> exposed files <span className="term-meta">/.env reachable</span></p>
                  <p className="term-sum"><span className="term-cursor"></span>3 findings · report sent to your inbox</p>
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
                kernscan is a security product, so we hold ourselves to the same standard we check
                for you. Here is what that means in practice. No fine print required.
              </p>
            </div>

            <div
              className={`sg-strip-wrap${stripEdges.left ? " fade-left" : ""}${stripEdges.right ? " fade-right" : ""}`}
              role="region"
              aria-label="Security safeguards"
              data-reveal
            >
              <ul
                className="sg-strip"
                ref={stripRef}
                tabIndex={0}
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
              <button className="btn btn-secondary" onClick={(e) => openModal("privacy", e.currentTarget)}>
                Read the privacy policy
              </button>
              <Link className="sg-scan-link" to="/scan">Or run the free scan <span aria-hidden="true">&rarr;</span></Link>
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
                allowance of Premium and Deep scans.
              </p>
            </div>

            <div className="plan-grid" data-reveal>
              {PLANS.map((p) => (
                <article className={`plan-card${p.featured ? " is-featured" : ""}`} key={p.id}>
                  <header className="plan-head">
                    <h3 className="plan-name">{p.name}</h3>
                    {p.featured && <span className="plan-tag">Most popular</span>}
                  </header>
                  <p className="plan-price">
                    <span className="plan-amount">{p.price === 0 ? "₹0" : `₹${p.price}`}</span>
                    <span className="plan-period">{p.price === 0 ? "forever" : "/ month"}</span>
                  </p>
                  <ul className="plan-list">
                    <li><strong>{p.deep}</strong> Premium or Deep scans per week</li>
                    <li>Unlimited standard scans</li>
                    <li>{p.price === 0 ? "Full report by email" : "Monitoring alerts by email"}</li>
                  </ul>
                  {p.price === 0 ? (
                    <Link className="btn plan-cta btn-secondary" to="/scan">
                      Scan free
                    </Link>
                  ) : (
                    <Link
                      className={`btn plan-cta ${p.featured ? "btn-primary" : "btn-secondary"}`}
                      to={`/checkout?plan=${p.id}`}
                    >
                      Upgrade
                    </Link>
                  )}
                </article>
              ))}
            </div>

            <p className="price-note" data-reveal>
              Prices are in INR, per month. Advanced-scan allowances reset every 7 days. Choose a
              plan to check out online.
            </p>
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
                  Check my website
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
            <a className="brand" href="#hero" aria-label="kernscan home">
              <BrandMark />
              <span className="brand-name">kernscan</span>
            </a>
            <p className="footer-mission">
              kernscan exists to make strong, continuous security understandable and attainable
              for every company, not just those with a security team.
            </p>
          </div>

          <nav className="footer-col" aria-label="Product">
            <span className="footer-col-title">Product</span>
            <a href="#how-it-works">How it works</a>
            <a href="#example-finding">Example report</a>
            <a href="#safeguards">Safeguards</a>
            <a href="#pricing">Pricing</a>
            <Link to="/scan">Free scan</Link>
            <Link to="/login">Log in</Link>
            <Link to="/register">Create account</Link>
          </nav>

          <nav className="footer-col" aria-label="Explore">
            <span className="footer-col-title">Explore</span>
            <Link to="/demo">Overview demo</Link>
            <Link to="/demo-assets">Assets demo</Link>
            <Link to="/demo-findings">Findings demo</Link>
            <Link to="/demo-connectors">Connectors demo</Link>
            <Link to="/about">About</Link>
          </nav>

          <nav className="footer-col" aria-label="Company">
            <span className="footer-col-title">Company</span>
            <button className="footer-link-btn" onClick={(e) => openModal("contact", e.currentTarget)}>Contact</button>
            <button className="footer-link-btn" onClick={(e) => openModal("privacy", e.currentTarget)}>Privacy</button>
            <button className="footer-link-btn" onClick={(e) => openModal("terms", e.currentTarget)}>Terms</button>
          </nav>
        </div>

        <div className="container footer-bottom">
          <p>© 2026 kernscan. All rights reserved.</p>
        </div>
      </footer>

      {/* ============ MODALS (contact / legal) ============ */}
      {modalKey && (
        <>
          <div className="modal-backdrop is-open" id="modalBackdrop" onClick={closeModal}></div>
          <div className={`modal is-open${modalKey === "explain" ? " modal-explain" : ""}`} id="modal" role="dialog" aria-modal="true" aria-labelledby={modalKey === "explain" ? "explain-title" : "modal-title"} ref={modalRef} tabIndex={-1}>
            <button className="modal-close" id="modalClose" type="button" aria-label="Close dialog" onClick={closeModal}>
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
            </button>
            <div className="modal-body">
              <ModalContent key={modalKey} modalKey={modalKey} onClose={closeModal} />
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
    body: "The free scan works today. Paid plans and monitoring are set up online - choose a plan to check out with card payment. The interactive product preview is also open if you want to explore first.",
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

function ModalContent({ modalKey, onClose }) {
  if (modalKey === "explain") return <ExplainStory />;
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
