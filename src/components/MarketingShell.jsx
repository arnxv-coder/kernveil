import { Link } from "react-router-dom";
import { BrandMark } from "./Icons.jsx";

// Shared chrome for the standalone marketing pages (pricing, legal, contact,
// about). The landing page keeps its own richer header/footer with the
// scroll-driven behaviors; this shell is static and reuses the same classes.
export default function MarketingShell({ children }) {
  return (
    <div className="marketing-page page-shell">
      <a className="skip-link" href="#main">Skip to content</a>

      <header className="site-header is-solid">
        <div className="container header-inner">
          <Link className="brand" to="/" aria-label="Kernveil home">
            <BrandMark />
            <span className="brand-name">Kernveil</span>
          </Link>

          <nav className="nav-desktop" aria-label="Primary">
            <Link className="nav-link" to="/#how-it-works">How it works</Link>
            <Link className="nav-link" to="/pricing">Pricing</Link>
            <Link className="nav-link" to="/demo-entry">Demo</Link>
            <Link className="nav-link" to="/about">About</Link>
            <Link className="nav-link" to="/login">Sign in</Link>
          </nav>

          <div className="header-actions">
            <Link className="btn btn-primary btn-sm" to="/scan">Free scan</Link>
          </div>
        </div>
      </header>

      <main id="main" className="page-main">
        {children}
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <div className="footer-brand">
            <Link className="brand" to="/" aria-label="Kernveil home">
              <BrandMark />
              <span className="brand-name">Kernveil</span>
            </Link>
            <p className="footer-mission">
              Kernveil exists to make strong, continuous security understandable and attainable
              for every company, not just those with a security team.
            </p>
          </div>

          <nav className="footer-col" aria-label="Product">
            <span className="footer-col-title">Product</span>
            <Link to="/#how-it-works">How it works</Link>
            <Link to="/#example-finding">Example report</Link>
            <Link to="/pricing">Pricing</Link>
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
            <Link to="/about">About</Link>
            <Link to="/contact">Contact</Link>
            <Link to="/login">Sign in</Link>
            <Link to="/privacy">Privacy</Link>
            <Link to="/terms">Terms</Link>
          </nav>
        </div>

        <div className="container footer-bottom">
          <p>© 2026 Kernveil. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}
