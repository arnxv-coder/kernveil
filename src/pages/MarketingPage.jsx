import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { BrandMark, ArrowIcon } from "../components/Icons.jsx";
import { useMarketingFx } from "../hooks/useMarketingFx.js";

const STEPS = [
  {
    num: "01",
    title: "Scan your website",
    body: "Enter a domain you own. We run live DNS and HTTP checks against it - nothing is generated or guessed.",
    list: [
      { done: true, text: "HTTPS and certificate" },
      { done: true, text: "Security headers" },
      { done: true, text: "Email authentication (SPF, DMARC)" },
    ],
  },
  {
    num: "02",
    title: "Understand every finding",
    body: "Each issue comes with what we found, the exact record behind it, and why it matters - written for a founder, not a pentester.",
    list: [
      { done: true, text: "Plain-English explanation" },
      { done: true, text: "The evidence attached" },
      { done: true, text: "Severity you can trust" },
    ],
  },
  {
    num: "03",
    title: "Fix what matters first",
    body: "Every finding includes a concrete next step. Fix the top issue, re-scan, and watch your grade improve.",
    list: [
      { done: true, text: "A clear next step" },
      { done: true, text: "Before/after grade" },
      { done: true, text: "Full report by email" },
    ],
  },
];

/* ============================================================
   MarketingPage
   ============================================================ */
export default function MarketingPage() {
  const rootRef = useRef(null);
  const [modalKey, setModalKey] = useState(null);
  const [mobileOpen, setMobileOpen] = useState(false);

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
        if (modalKey) setModalKey(null);
        if (mobileOpen) setMobileOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalKey, mobileOpen]);

  const lastFocus = useRef(null);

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
            <a href="#example-finding" className="nav-link">Example report</a>
            <Link className="nav-link" to="/demo-entry">Demo</Link>
          </nav>

          <div className="header-actions">
            <Link className="btn btn-primary btn-sm" to="/scan">
              Free scan
              <ArrowIcon />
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
            <Link className="mm-link" to="/demo-entry" onClick={() => setMobileOpen(false)}>Demo</Link>
          </nav>
          <div className="mobile-menu-actions">
            <Link className="btn btn-primary" to="/scan" onClick={() => setMobileOpen(false)}>
              Check if your site is secure
              <ArrowIcon />
            </Link>
          </div>
        </div>
      )}

      <main id="main">
        {/* ============ HERO ============ */}
        <section className="hero" id="hero">
          <div className="hero-bg" data-hero-bg aria-hidden="true">
            <div className="hero-grid" aria-hidden="true"></div>
            <div className="hero-network" data-hero-network aria-hidden="true">
              <svg className="network-svg" viewBox="0 0 700 560" fill="none" preserveAspectRatio="xMidYMid slice">
                <defs>
                  <linearGradient id="edgeGrad" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0" stopColor="rgba(62, 207, 142, 0)" />
                    <stop offset="0.5" stopColor="rgba(62, 207, 142, 0.4)" />
                    <stop offset="1" stopColor="rgba(62, 207, 142, 0)" />
                  </linearGradient>
                </defs>
                <g className="edges" stroke="url(#edgeGrad)" strokeWidth="1">
                  <line x1="120" y1="120" x2="330" y2="90" className="edge" />
                  <line x1="330" y1="90" x2="540" y2="150" className="edge" />
                  <line x1="120" y1="120" x2="190" y2="300" className="edge" />
                  <line x1="330" y1="90" x2="300" y2="260" className="edge" />
                  <line x1="540" y1="150" x2="430" y2="300" className="edge" />
                  <line x1="300" y1="260" x2="190" y2="300" className="edge" />
                  <line x1="300" y1="260" x2="430" y2="300" className="edge" />
                  <line x1="190" y1="300" x2="120" y2="440" className="edge" />
                  <line x1="480" y1="300" x2="430" y2="300" className="edge" />
                  <line x1="540" y1="150" x2="620" y2="320" className="edge" />
                  <line x1="620" y1="320" x2="430" y2="300" className="edge" />
                  <line x1="330" y1="90" x2="150" y2="40" className="edge" />
                </g>
                <g className="nodes">
                  <circle cx="120" cy="120" r="5" /><circle cx="330" cy="90" r="7" className="hub" />
                  <circle cx="540" cy="150" r="5" /><circle cx="190" cy="300" r="4.5" />
                  <circle cx="300" cy="260" r="6" className="hub" /><circle cx="430" cy="300" r="5" />
                  <circle cx="120" cy="440" r="4" /><circle cx="620" cy="320" r="4.5" />
                  <circle cx="150" cy="40" r="4" />
                </g>
                <g className="pulses">
                  <circle r="3" fill="#63e6ab" className="pulse-dot" />
                </g>
              </svg>
            </div>
            <div className="hero-glow hero-glow-a" aria-hidden="true"></div>
            <div className="hero-glow hero-glow-b" aria-hidden="true"></div>
          </div>

          <div className="container hero-inner">
            <div className="hero-copy" data-hero-copy>
              <span className="eyebrow" data-reveal>
                Free website security check
              </span>
              <h1 className="hero-title">
                <span className="line" data-hero-line>See what your website exposes.</span>
                <span className="line line-accent" data-hero-line>Fix what matters first.</span>
              </h1>
              <p className="hero-sub" data-hero-sub>
                Kernveil runs real checks against your domain - HTTPS, security headers,
                email authentication, exposed files - explains each finding in plain English,
                and tells you what to fix first.
              </p>
              <div className="hero-cta" data-hero-cta>
                <Link className="btn btn-primary btn-lg" to="/scan" data-magnetic>
                  Check if your site is secure
                  <ArrowIcon />
                </Link>
                <Link className="btn btn-secondary btn-lg" to="/demo-entry" data-magnetic>
                  Explore the demo
                </Link>
              </div>
              <p className="hero-note" data-hero-note>
                Free scan of your own domain. No account, no signup.
              </p>
            </div>

            {/* ============ HERO PRODUCT VISUAL ============ */}
            <div className="hero-visual" data-hero-visual aria-label="Interactive preview of the Kernveil demo workspace">
              <div className="hud-card" data-hud>
                <header className="hud-head">
                  <div className="hud-brand">
                    <BrandMark small />
                    <span className="hud-title">Kernveil</span>
                  </div>
                  <div className="hud-pills">
                    <span className="badge badge-teal"><span className="dot"></span>Demo workspace</span>
                    <span className="badge badge-ghost hud-status"><span className="dots" aria-hidden="true"><i></i><i></i><i></i></span>Monitoring</span>
                  </div>
                </header>

                <div className="hud-body">
                  <div className="hud-top">
                    <div className="risk-gauge" data-gauge>
                      <svg viewBox="0 0 120 120" className="gauge" aria-hidden="true">
                        <defs>
                          <linearGradient id="gaugeGrad" x1="0" y1="1" x2="1" y2="0">
                            <stop offset="0" stopColor="#ff646e" />
                            <stop offset="0.45" stopColor="#f6c453" />
                            <stop offset="1" stopColor="#3ecf8e" />
                          </linearGradient>
                        </defs>
                        <circle className="gauge-track" cx="60" cy="60" r="50" />
                        <circle className="gauge-value" id="gaugeArc" cx="60" cy="60" r="50"
                          pathLength="100" stroke="url(#gaugeGrad)" />
                      </svg>
                      <div className="gauge-center">
                        <span className="gauge-num mono" data-count="74">0</span>
                        <span className="gauge-label">risk score</span>
                      </div>
                    </div>

                    <div className="hud-metrics">
                      <div className="metric">
                        <span className="metric-val mono" data-count="2">0</span>
                        <span className="metric-label"><span className="sev sev-critical">Critical</span></span>
                      </div>
                      <div className="metric">
                        <span className="metric-val mono" data-count="9">0</span>
                        <span className="metric-label"><span className="sev sev-high">High</span></span>
                      </div>
                      <div className="metric">
                        <span className="metric-val mono" data-count="14">0</span>
                        <span className="metric-label">Assets monitored</span>
                      </div>
                    </div>
                  </div>

                  <div className="hud-trend">
                    <div className="hud-block-head">
                      <span>Risk trend</span>
                      <span className="mono hud-trend-delta">-6% this month</span>
                    </div>
                    <svg className="trend-chart" viewBox="0 0 300 74" preserveAspectRatio="none" aria-hidden="true">
                      <defs>
                        <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0" stopColor="rgba(62, 207, 142, 0.24)" />
                          <stop offset="1" stopColor="rgba(62, 207, 142, 0)" />
                        </linearGradient>
                      </defs>
                      <path className="trend-area" d="M0,52 L34,44 L68,48 L102,38 L136,42 L170,30 L204,34 L238,22 L272,26 L300,16 L300,74 L0,74 Z" fill="url(#trendFill)" />
                      <path className="trend-line" id="trendLine" d="M0,52 L34,44 L68,48 L102,38 L136,42 L170,30 L204,34 L238,22 L272,26 L300,16" />
                    </svg>
                  </div>

                  <div className="hud-findings">
                    <div className="hud-block-head">
                      <span>Recent findings</span>
                      <Link to="/demo-findings" className="hud-more">View all</Link>
                    </div>
                    <ul className="hud-findings-list">
                      <li className="hud-finding">
                        <span className="sev sev-critical">Critical</span>
                        <span className="hud-finding-text">Publicly exposed storage resource</span>
                        <span className="hud-finding-asset mono">prod-web-01</span>
                      </li>
                      <li className="hud-finding">
                        <span className="sev sev-high">High</span>
                        <span className="hud-finding-text">Open database port on shared host</span>
                        <span className="hud-finding-asset mono">db-main</span>
                      </li>
                      <li className="hud-finding">
                        <span className="sev sev-medium">Medium</span>
                        <span className="hud-finding-text">Overly permissive access policy</span>
                        <span className="hud-finding-asset mono">billing-app</span>
                      </li>
                    </ul>
                  </div>
                </div>

                <footer className="hud-foot">
                  <span className="hud-foot-item"><span className="status-dot" aria-hidden="true"></span> Continuous monitoring</span>
                  <span className="hud-foot-item mono">Last checked 2m ago</span>
                </footer>

                {/* ambient effects over the card */}
                <div className="hud-scan" aria-hidden="true"></div>
                <div className="hud-sweep" aria-hidden="true"></div>
                <div className="hud-corner-glow" aria-hidden="true"></div>
              </div>
            </div>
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
                        <span className={item.done ? "sev sev-resolved" : "sev sev-low"}>{item.done ? "✓" : "·"}</span>
                        {item.text}
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </div>
        </section>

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
                  attackers actually use — missing HTTPS enforcement, absent security headers,
                  broken email authentication, and publicly exposed files. It takes a few
                  seconds and needs no account.
                </p>
                <ul className="scan-promo-list">
                  <li>Real DNS and HTTP checks, not generated noise</li>
                  <li>Seven checks with the exact record we found</li>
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
                <div className="scan-promo-row">
                  <span className="scan-promo-host">stripe.com</span>
                  <span className="scan-promo-grade">A</span>
                </div>
                <div className="scan-promo-bar"><i style={{ width: "100%" }}></i></div>
                <div className="scan-promo-row">
                  <span className="scan-promo-host">github.com</span>
                  <span className="scan-promo-grade">A</span>
                </div>
                <div className="scan-promo-bar"><i style={{ width: "96%" }}></i></div>
                <div className="scan-promo-row">
                  <span className="scan-promo-host">wikipedia.org</span>
                  <span className="scan-promo-grade">B</span>
                </div>
                <div className="scan-promo-bar"><i style={{ width: "88%" }}></i></div>
                <div className="scan-promo-row">
                  <span className="scan-promo-host">example.com</span>
                  <span className="scan-promo-grade">B</span>
                </div>
                <div className="scan-promo-bar"><i style={{ width: "81%" }}></i></div>
              </div>
            </div>
          </div>
        </section>

        {/* ============ FINAL CTA ============ */}
        <section className="final-cta" id="cta">
          <div className="final-cta-glow" aria-hidden="true"></div>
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
            <a href="#example-finding">Example report</a>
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
            <button className="footer-link-btn" onClick={(e) => openModal("contact", e.currentTarget)}>Contact</button>
            <button className="footer-link-btn" onClick={(e) => openModal("privacy", e.currentTarget)}>Privacy</button>
            <button className="footer-link-btn" onClick={(e) => openModal("terms", e.currentTarget)}>Terms</button>
          </nav>
        </div>

        <div className="container footer-bottom">
          <p>© 2026 Kernveil. All rights reserved.</p>
        </div>
      </footer>

      {/* ============ MODALS (contact / legal) ============ */}
      {modalKey && (
        <>
          <div className="modal-backdrop is-open" id="modalBackdrop" onClick={closeModal}></div>
          <div className="modal is-open" id="modal" role="dialog" aria-modal="true">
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
    title: "We are still building.",
    body: "Kernveil is in development and not accepting sign-ups yet. You can explore the interactive product preview now; when accounts open, they will be announced here.",
  },
  privacy: {
    label: "Privacy",
    title: "Privacy",
    body: "The demo stores nothing: its data is seeded and lives in your browser. If you run a free scan, we use the email you submit only to send your report and to follow up about that scan - we never sell or share it. Your address and the scan report are stored on our side so we can answer follow-ups; reply to any email we send you to have your address deleted. The verification cookie holds a signed, 10-minute code and nothing else, and there are no tracking cookies. Email delivery is handled by our mail provider.",
  },
  terms: {
    label: "Terms",
    title: "Terms of use",
    body: "The interactive product preview shows fictional example data for illustration. The free scan is an automated, best-effort check of publicly reachable configuration - it is not a professional security assessment and should not be the basis for a security decision. Only scan domains you own or are authorised to test. Reports are provided as-is, without warranty.",
  },
};

function ModalContent({ modalKey, onClose }) {
  const c = MODAL_CONTENT[modalKey] || MODAL_CONTENT.terms;
  return (
    <>
      <span className="badge badge-teal"><span className="dot"></span>{c.label}</span>
      <h3>{c.title}</h3>
      <p>{c.body}</p>
      <div className="modal-actions">
        <button className="btn btn-secondary" type="button" onClick={onClose}>
          Back to the site
        </button>
      </div>
    </>
  );
}