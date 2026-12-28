import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BrandMark } from "./Icons.jsx";
import ThemeToggle from "./ThemeToggle.jsx";
import { useSmoothScroll, getLenis } from "../hooks/useSmoothScroll.js";

// Shared chrome for the standalone marketing pages (pricing, legal, contact,
// about, login, dashboard). The landing page keeps its own richer header/footer
// with the scroll-driven behaviors; this shell is static and reuses the same
// classes - including the mobile menu below 980px, where the desktop nav hides.
export default function MarketingShell({ children }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  useSmoothScroll();

  useEffect(() => {
    if (!mobileOpen) return;
    document.documentElement.classList.add("no-scroll");
    getLenis()?.stop();
    const onKey = (e) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.documentElement.classList.remove("no-scroll");
      getLenis()?.start();
      window.removeEventListener("keydown", onKey);
    };
  }, [mobileOpen]);

  const close = () => setMobileOpen(false);

  return (
    <div className="marketing-page page-shell">
      <a className="skip-link" href="#main">Skip to content</a>

      <header className="site-header is-solid">
        <div className="container header-inner">
          <Link className="brand" to="/" aria-label="kernscan home">
            <BrandMark />
            <span className="brand-name">kernscan</span>
          </Link>

          <nav className="nav-desktop" aria-label="Primary">
            <Link className="nav-link" to="/#how-it-works">How it works</Link>
            <Link className="nav-link" to="/#example-finding">Example report</Link>
            <Link className="nav-link" to="/pricing">Pricing</Link>
            <Link className="nav-link" to="/demo-entry">Demo</Link>
            <Link className="nav-link" to="/about">About</Link>
            <Link className="nav-link" to="/journey">Journey</Link>
            <Link className="nav-link" to="/login">Log in</Link>
          </nav>

          <div className="header-actions">
            <ThemeToggle />
            <Link className="btn btn-secondary btn-sm header-signup" to="/register">Sign up</Link>
            <Link className="btn btn-primary btn-sm" to="/scan">Free scan</Link>
            <button
              className="mobile-toggle"
              type="button"
              aria-label={mobileOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileOpen}
              aria-controls="shell-mobile-menu"
              onClick={() => setMobileOpen((v) => !v)}
            >
              <span></span><span></span><span></span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile menu - the desktop nav hides below 980px */}
      {mobileOpen && (
        <div className="mobile-menu is-open" id="shell-mobile-menu">
          <nav className="mobile-menu-nav" aria-label="Mobile">
            <Link className="mm-link" to="/#how-it-works" onClick={close}>How it works</Link>
            <Link className="mm-link" to="/#example-finding" onClick={close}>Example report</Link>
            <Link className="mm-link" to="/pricing" onClick={close}>Pricing</Link>
            <Link className="mm-link" to="/demo-entry" onClick={close}>Demo</Link>
            <Link className="mm-link" to="/about" onClick={close}>About</Link>
            <Link className="mm-link" to="/journey" onClick={close}>Journey</Link>
            <Link className="mm-link" to="/login" onClick={close}>Log in</Link>
            <Link className="mm-link" to="/register" onClick={close}>Create account</Link>
          </nav>
          <div className="mobile-menu-actions">
            <Link className="btn btn-primary" to="/scan" onClick={close}>
              Check if your site is secure
            </Link>
          </div>
        </div>
      )}

      <main id="main" className="page-main">
        {children}
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <div className="footer-brand">
            <Link className="brand" to="/" aria-label="kernscan home">
              <BrandMark />
              <span className="brand-name">kernscan</span>
            </Link>
            <p className="footer-mission">
              kernscan exists to make strong, continuous security understandable and attainable
              for every company, not just those with a security team.
            </p>
          </div>

          <nav className="footer-col" aria-label="Product">
            <span className="footer-col-title">Product</span>
            <Link to="/scan">Free scan</Link>
            <Link to="/pricing">Pricing</Link>
            <Link to="/demo-entry">Demo workspace</Link>
            <Link to="/login">Log in</Link>
            <Link to="/register">Create account</Link>
          </nav>

          <nav className="footer-col" aria-label="Explore">
            <span className="footer-col-title">Explore</span>
            <Link to="/#how-it-works">How it works</Link>
            <Link to="/#example-finding">Example report</Link>
            <Link to="/guides">Guides</Link>
            <Link to="/guides">Guides</Link>
            <Link to="/about">About</Link>
            <Link to="/guides">Guides</Link>
          </nav>

          <nav className="footer-col" aria-label="Company">
            <span className="footer-col-title">Company</span>
            <Link to="/contact">Contact</Link>
            <Link to="/privacy">Privacy</Link>
            <Link to="/terms">Terms</Link>
          </nav>
        </div>

        <div className="container footer-bottom">
          <span>© {new Date().getFullYear()} kernscan. All rights reserved.</span>
        </div>
      </footer>
    </div>
  );
}
