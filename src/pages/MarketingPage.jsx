import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { BrandMark } from "../components/Icons.jsx";
import { RollText, RelayArrow, TraceFrame, CheckIcon } from "../components/MotionBits.jsx";
import { useMarketingFx } from "../hooks/useMarketingFx.js";
import { useSmoothScroll, getLenis } from "../hooks/useSmoothScroll.js";
import ScanRouteStage from "../components/ScanRouteStage.jsx";
import HeroField from "../components/HeroField.jsx";
import ThemeToggle from "../components/ThemeToggle.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";


/* Four rules, chosen because each one changes what a visitor can expect from
   the scan itself - not because a compliance checklist asked for it. */
const SAFEGUARDS = [
  {
    title: "Private ranges blocked",
    note: "The scanner refuses internal addresses before it sends a single request.",
  },
  {
    title: "No tracking",
    note: "No ad pixels, no third-party analytics. One first-party performance beacon.",
  },
  {
    title: "One-time codes",
    note: "HttpOnly cookie, ten-minute expiry, locked after five wrong attempts.",
  },
  {
    title: "Delete on request",
    note: "Reply to any email and we delete your saved address and scans.",
  },
];

// Kept in sync with api/_lib/plans.js - the server is the source of truth for
// the actual allowance; this list is only what the page shows.
const PLANS = [
  { id: "free", name: "Free", price: 0, deep: 2 },
  { id: "essential", name: "Essential", price: 299, deep: 7, featured: true },
  { id: "premium", name: "Premium", price: 399, deep: 25 },
  { id: "elite", name: "Elite", price: 499, deep: 50 },
];

const FAQS = [
  {
    q: "Is the website scan really free?",
    a: "Yes. The 11 standard checks are free and unlimited, with no signup. You only confirm your email when you want the full report in your inbox or scans saved to a dashboard.",
  },
  {
    q: "Do I need a security background to read the report?",
    a: "No. Every check is written in plain English: what was found, why it matters, and the one next step to fix it. Technical evidence sits underneath for your developer.",
  },
  {
    q: "What do Premium and Deep scans add?",
    a: "Premium adds CORS, cookie and CSP policy checks plus five more exposed-file paths. Deep adds HTTP-method, redirect-chain and scoped subdomain checks with 13 more paths. Both draw on your plan's weekly advanced-scan allowance.",
  },
  {
    q: "Is it safe to scan my own domain?",
    a: "The scanner only makes normal public web and DNS requests - never exploits or brute-force - and refuses private or internal addresses. Only scan domains you own or are authorised to test.",
  },
  {
    q: "What happens to my data?",
    a: "No ad pixels and no third-party analytics. If you request a full report we store your email and scan so you can follow up, and replying to any email we send deletes them.",
  },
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
  const [quickBusy, setQuickBusy] = useState(false);
  const quickTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(quickTimer.current), []);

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
    if (quickBusy) return;
    const domain = quickDomain.trim();
    if (!domain) return;
    setQuickBusy(true);
    // Let the button morph to "Opening scan" before the page changes.
    quickTimer.current = window.setTimeout(() => {
      navigate(`/scan?domain=${encodeURIComponent(domain)}`);
    }, 420);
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
      <div className="scroll-meter" aria-hidden="true"><span data-scroll-meter></span></div>

      {/* ============ HEADER ============ */}
      <header className="site-header" id="site-header">
        <div className="container header-inner">
          <a className="brand" href="#hero" aria-label="kernscan home">
            <BrandMark />
            <span className="brand-name">kernscan</span>
          </a>

          <nav className="nav-desktop" aria-label="Primary">
            <a href="#product" className="nav-link"><RollText text="Product" /></a>
            <a href="#how-it-works" className="nav-link"><RollText text="How it works" /></a>
            <a href="#pricing" className="nav-link"><RollText text="Pricing" /></a>
            <a href="#faq" className="nav-link"><RollText text="FAQ" /></a>
            <Link className="nav-link" to="/demo-entry"><RollText text="Demo" /></Link>
          </nav>

          <div className="header-actions">
            <ThemeToggle />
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
            <a href="#product" className="mm-link" onClick={() => setMobileOpen(false)}>Product</a>
            <a href="#how-it-works" className="mm-link" onClick={() => setMobileOpen(false)}>How it works</a>
            <a href="#pricing" className="mm-link" onClick={() => setMobileOpen(false)}>Pricing</a>
            <a href="#faq" className="mm-link" onClick={() => setMobileOpen(false)}>FAQ</a>
            <Link className="mm-link" to="/demo-entry" onClick={() => setMobileOpen(false)}>Demo</Link>
            <Link className="mm-link" to="/guides" onClick={() => setMobileOpen(false)}>Guides</Link>
            <Link className="mm-link" to="/about" onClick={() => setMobileOpen(false)}>About</Link>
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
          <div className="hero-spot" aria-hidden="true"></div>
          <HeroField />

          <div className="container hero-inner">
            <div className="hero-copy" data-hero-copy>
              <p className="eyebrow hero-eyebrow" data-hero-note>Website security scan</p>
              <h1 className="hero-title">
                <span className="line"><span className="line-in" data-hero-line>Your website</span></span>
                <span className="line"><span className="line-in" data-hero-line>might have a</span></span>
                <span className="line line--mark">
                  <span className="line-in" data-hero-line>
                    weak spot.
                    <svg
                      className="hero-mark"
                      viewBox="0 0 340 96"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                      focusable="false"
                    >
                      <path
                        pathLength="1"
                        d="M 172 8 C 268 6 332 25 333 49 C 334 75 250 90 160 89 C 70 88 8 70 9 47 C 10 23 88 8 186 10"
                      />
                    </svg>
                    <svg
                      className="hero-mark-spark"
                      viewBox="0 0 18 18"
                      aria-hidden="true"
                      focusable="false"
                    >
                      <path d="M9 1.5v15M1.5 9h15" />
                    </svg>
                  </span>
                </span>
                <span className="line line-accent"><span className="line-in" data-hero-line>Find it first.</span></span>
              </h1>
              <p className="hero-sub" data-hero-sub>
                See potential security issues before they cost you customers, and know
                what to fix next.
              </p>
              <form className="hero-domain-form" onSubmit={onQuickScan} data-hero-cta>
                <label className="sr-only" htmlFor="hero-domain">Domain to scan</label>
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
                  <button
                    className="hero-domain-submit"
                    type="submit"
                    data-magnetic
                    data-sent={quickBusy ? "true" : "false"}
                    disabled={quickBusy}
                  >
                    <span className="morph" aria-live="polite">
                      <span className="morph-a">
                        Check my website
                        <RelayArrow />
                      </span>
                      <span className="morph-b">
                        Opening scan
                        <CheckIcon />
                      </span>
                    </span>
                  </button>
                </div>
                <p className="hero-trust" data-hero-note>
                  <span className="hero-trust-item"><CheckIcon /> Free, no signup · 11 checks · ~10 seconds</span>
                </p>
              </form>
            </div>
          </div>
        </section>

        {/* ============ PRODUCT DEMONSTRATION ============ */}
        {/* A composed sample report: it shows the shape of a real kernscan
            result (checks, severities, evidence, remediation) and is labelled
            as a sample - it never claims to be a live scan. */}
        <section className="product-demo seam-section" id="product" aria-labelledby="product-title">
          <SectionSeam />
          <div className="container" data-parallax="20">
            <div className="section-head grid-12" data-reveal data-scrub-in>
              <p className="eyebrow section-eyebrow mono">THE REPORT</p>
              <h2 className="section-title" id="product-title">
                Every finding comes with its evidence.
              </h2>
              <p className="section-lede">
                This is a sample report. When you scan your own domain, the same
                layout is filled with what the scanner actually found - the exact
                DNS record or header it saw, why it matters, and the fix.
              </p>
            </div>

            <div className="report-frame" data-reveal data-light role="img" aria-label="Sample kernscan report showing check results, severities, evidence and a remediation preview">
              <div className="report-chrome" aria-hidden="true">
                <span className="report-chrome-dot" />
                <span className="report-chrome-title mono">kernscan report — sample</span>
                <span className="report-chrome-score mono">B · 78/100</span>
              </div>

              <div className="report-body">
                <div className="report-side">
                  <p className="report-host mono">example.com</p>
                  <p className="report-meta">
                    11 standard checks · free scan · sample data
                  </p>
                  <div className="report-tally mono" aria-hidden="true">
                    <span data-tone="ok">6 pass</span>
                    <span data-tone="warn">2 need work</span>
                    <span data-tone="bad">1 failing</span>
                  </div>
                </div>

                <ul className="report-checks">
                  <li className="report-check" data-tone="ok">
                    <div className="report-check-head">
                      <span className="report-check-title">HTTPS enforcement</span>
                      <span className="report-badge mono" data-tone="ok">PASS</span>
                    </div>
                    <p className="report-check-note">HTTP requests are upgraded and HSTS is set.</p>
                  </li>
                  <li className="report-check" data-tone="ok">
                    <div className="report-check-head">
                      <span className="report-check-title">TLS certificate</span>
                      <span className="report-badge mono" data-tone="ok">PASS</span>
                    </div>
                    <p className="report-check-note">Valid certificate, expires in 42 days.</p>
                  </li>
                  <li className="report-check" data-tone="warn">
                    <div className="report-check-head">
                      <span className="report-check-title">Security headers</span>
                      <span className="report-badge mono" data-tone="warn">NEEDS WORK</span>
                    </div>
                    <dl className="report-evidence mono">
                      <div><dt>content-security-policy</dt><dd>missing</dd></div>
                      <div><dt>x-frame-options</dt><dd>DENY</dd></div>
                    </dl>
                    <p className="report-fix">
                      Fix: add a Content-Security-Policy header so the browser only loads
                      scripts you trust.
                    </p>
                  </li>
                  <li className="report-check" data-tone="bad">
                    <div className="report-check-head">
                      <span className="report-check-title">Email authentication (DMARC)</span>
                      <span className="report-badge mono" data-tone="bad">FAILING</span>
                    </div>
                    <dl className="report-evidence mono">
                      <div><dt>_dmarc.example.com TXT</dt><dd>no record found</dd></div>
                    </dl>
                    <p className="report-fix">
                      Fix: publish <span className="mono">"v=DMARC1; p=quarantine"</span> so
                      spoofed mail from your domain is quarantined instead of delivered.
                    </p>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* ============ HOW IT WORKS ============ */}
        <section className="hiw seam-section" id="how-it-works" aria-labelledby="hiw-title">
          <SectionSeam />
          <div className="container" data-parallax="20">
            <div className="section-head grid-12" data-reveal data-scrub-in>
              <p className="eyebrow section-eyebrow mono">HOW IT WORKS</p>
              <h2 className="section-title" id="hiw-title">
                From domain to answers in one pass.
              </h2>
            </div>

            <ol className="hiw-grid grid-12" data-reveal-group>
              <li className="hiw-step" data-reveal data-light style={{ "--i": 0 }}>
                <span className="hiw-num mono" aria-hidden="true">01</span>
                <div className="hiw-body">
                  <h3 className="hiw-title">Enter your domain</h3>
                  <p className="hiw-note">
                    No account, no card. Just the site you want checked - the scan
                    takes a domain and nothing else.
                  </p>
                </div>
              </li>
              <li className="hiw-step" data-reveal data-light style={{ "--i": 1 }}>
                <span className="hiw-num mono" aria-hidden="true">02</span>
                <div className="hiw-body">
                  <h3 className="hiw-title">The scanner runs 11 checks</h3>
                  <p className="hiw-note">
                    HTTPS and HSTS, the TLS certificate, security headers, SPF, DKIM,
                    DMARC, DNS hygiene and exposed files - read live, in about ten seconds.
                  </p>
                </div>
              </li>
              <li className="hiw-step" data-reveal data-light style={{ "--i": 2 }}>
                <span className="hiw-num mono" aria-hidden="true">03</span>
                <div className="hiw-body">
                  <h3 className="hiw-title">Read findings, ranked</h3>
                  <p className="hiw-note">
                    Each check gets a plain-English verdict and a severity, so the one
                    thing that actually matters is on top.
                  </p>
                </div>
              </li>
              <li className="hiw-step" data-reveal data-light style={{ "--i": 3 }}>
                <span className="hiw-num mono" aria-hidden="true">04</span>
                <div className="hiw-body">
                  <h3 className="hiw-title">Fix it, with the evidence attached</h3>
                  <p className="hiw-note">
                    Every finding shows the record or header it saw and the concrete
                    next step - hand the report to your developer and ship the fix.
                  </p>
                </div>
              </li>
            </ol>

            <div className="hiw-cta" data-reveal>
              <Link className="btn btn-primary" to="/scan">Scan a website free</Link>
              <Link className="btn btn-secondary" to="/demo-entry">Explore the demo</Link>
            </div>
          </div>
        </section>

        {/* ============ DEMO WORKSPACE ============ */}
        <section className="demo-band" id="demo" aria-labelledby="demo-title">
          <div className="container demo-band-inner" data-reveal>
            <div className="demo-band-copy">
              <p className="eyebrow section-eyebrow mono">THE WORKSPACE</p>
              <h2 className="section-title" id="demo-title">
                See the full product before you pay for it.
              </h2>
              <p className="section-lede">
                The demo workspace opens the whole dashboard with seeded example data:
                projects, scan history, findings triage, remediation status, cloud and
                website checks, reports. Everything is clickable; nothing is real.
              </p>
              <div className="hiw-cta demo-band-cta">
                <Link className="btn btn-primary" to="/demo-entry">Open the demo workspace</Link>
              </div>
            </div>
            <div className="demo-band-side" aria-hidden="true">
              <span className="demo-band-row mono"><i data-tone="bad" /> 1 failing</span>
              <span className="demo-band-row mono"><i data-tone="warn" /> 2 need work</span>
              <span className="demo-band-row mono"><i data-tone="ok" /> 6 passed</span>
              <span className="demo-band-row mono demo-band-row-note"><i data-tone="none" /> report ready</span>
            </div>
          </div>
        </section>

        {/* ============ SAFEGUARDS ============ */}
        <section className="safeguards seam-section" id="safeguards" aria-labelledby="safeguards-title">
          <SectionSeam />
          <div className="container" data-parallax="28">
            <div className="section-head grid-12" data-reveal data-scrub-in>
              <h2 className="section-title" id="safeguards-title">
                Careful by default,
                <span className="sg-title-accent">quiet by design.</span>
              </h2>
              <p className="section-lede">
                We hold ourselves to the same standard we check for you. Four rules we
                never bend.
              </p>
            </div>

            <ul className="sg-grid grid-12" aria-label="Security safeguards" data-parallax="14">
              {SAFEGUARDS.map((item, i) => (
                <li className="sg-item" key={item.title} data-reveal data-light style={{ "--i": i }}>
                  <span className="sg-item-index mono" aria-hidden="true">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <div className="sg-item-body">
                    <h3 className="sg-item-title">{item.title}</h3>
                    <p className="sg-item-note">{item.note}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ============ PRICING ============ */}
        <section className="pricing seam-section" id="pricing" aria-labelledby="pricing-title">
          <SectionSeam />
          <div className="container" data-parallax="28">
            <div className="section-head grid-12" data-reveal data-scrub-in>
              <h2 className="section-title" id="pricing-title">
                Free to check. Cheap to keep watching.
              </h2>
              <p className="section-lede">
                Standard scans are free and unlimited. Paid plans add monitoring of your
                domain and a weekly allowance of Premium and Deep scans.
              </p>
            </div>

            <div className="plan-grid grid-12" data-reveal>
              {PLANS.map((p) => (
                <article className={`plan-card${p.featured ? " is-featured" : ""}`} key={p.id} data-light>
                  {p.featured && <TraceFrame />}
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
                      to={`/contact?plan=${p.id}`}
                    >
                      Contact us
                    </Link>
                  )}
                </article>
              ))}
            </div>

            <p className="price-note" data-reveal>
              Prices in INR, per month. Advanced-scan allowances reset every 7 days. Paid plans are
              set up with our team - get in touch to start one.
            </p>
          </div>
        </section>

        {/* ============ FAQ ============ */}
        <section className="faq seam-section" id="faq" aria-labelledby="faq-title">
          <SectionSeam />
          <div className="container" data-parallax="28">
            <div className="section-head" data-reveal data-scrub-in>
              <h2 className="section-title" id="faq-title">Questions, answered plainly.</h2>
              <p className="section-lede">
                What founders ask before they type in a domain.
              </p>
            </div>
            <div className="faq-list" data-reveal-group>
              {FAQS.map((item, i) => (
                <details className="faq-item" key={item.q} data-reveal data-light>
                  <summary className="faq-q">
                    <span className="faq-num mono" aria-hidden="true">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className="faq-q-text">{item.q}</span>
                    <span className="faq-plus" aria-hidden="true" />
                  </summary>
                  <div className="faq-a">
                    <div><p>{item.a}</p></div>
                  </div>
                </details>
              ))}
            </div>
          </div>
        </section>


      </main>

      {/* ============ FOOTER ============ */}
      <footer className="site-footer" id="site-footer" data-reveal>
        <div className="container footer-inner grid-12" data-parallax="12">
          <div className="footer-brand">
            <a className="brand" href="#hero" aria-label="kernscan home">
              <BrandMark />
              <span className="brand-name">kernscan</span>
            </a>
            <p className="footer-mission">
              Strong, continuous security made understandable and attainable for every
              company, not just those with a security team.
            </p>
          </div>

          <nav className="footer-col" aria-label="Product">
            <span className="footer-col-title">Product</span>
            <a href="#how-it-works">How it works</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
            <Link to="/scan">Free scan</Link>
          </nav>

          <nav className="footer-col" aria-label="Explore">
            <span className="footer-col-title">Explore</span>
            <Link to="/demo-entry">Demo workspace</Link>
            <Link to="/guides">Guides</Link>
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
          <div className="modal is-open" id="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" ref={modalRef} tabIndex={-1}>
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

/* Section transition: a hairline that draws outward from a central node as the
   next section scrolls in (animated in useMarketingFx; static rule without JS). */
function SectionSeam() {
  return (
    <div className="seam" aria-hidden="true">
      <span className="seam-line" />
      <span className="seam-node" />
    </div>
  );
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
