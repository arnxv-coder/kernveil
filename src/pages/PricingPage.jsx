import { Link } from "react-router-dom";
import MarketingShell from "../components/MarketingShell.jsx";
import { CONTACT_EMAIL, PLANS } from "../lib/plans-ui.js";
import { usePageMeta } from "../lib/usePageMeta.js";

export default function PricingPage() {
  usePageMeta(
    "Pricing - kernscan",
    "Free standard scans forever. Premium and Deep scan allowances and monitoring from ₹299/month: Essential ₹299, Premium ₹399, Elite ₹499."
  );

  return (
    <MarketingShell>
      <section className="page-hero">
        <div className="container">
          <p className="eyebrow">Pricing</p>
          <h1 className="page-title">Free to check. Cheap to keep watching.</h1>
          <p className="page-lede">
            The standard scan is free and unlimited. Paid plans add monitoring of your domain -
            we re-scan and email you when something changes - plus a weekly allowance of Premium and Deep scans.
          </p>
        </div>
      </section>

      <section className="section page-section">
        <div className="container">
          <div className="plan-grid">
            {PLANS.map((p) => (
              <article className={`plan-card${p.featured ? " is-featured" : ""}`} key={p.id}>
                <header className="plan-head">
                  <h2 className="plan-name">{p.name}</h2>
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
                  <a
                    className={`btn plan-cta ${p.featured ? "btn-primary" : "btn-secondary"}`}
                    href={`mailto:${CONTACT_EMAIL}?subject=kernscan%20${encodeURIComponent(p.name)}%20plan`}
                  >
                    Upgrade
                  </a>
                )}
              </article>
            ))}
          </div>

          <p className="price-note">
            Prices are in INR, per month. Advanced-scan allowances reset every 7 days. Online
            checkout is being set up, so upgrades are invoiced by email for now.
          </p>
        </div>
      </section>

      <section className="section page-section">
        <div className="container">
          <div className="page-callout">
            <div>
              <h2 className="page-callout-title">Not sure which plan fits?</h2>
              <p className="page-callout-lede">
                Run a free scan first - it shows what your site exposes and what Premium and Deep scans add.
                If you still have questions, email us and a human answers.
              </p>
            </div>
            <div className="page-callout-actions">
              <Link className="btn btn-primary" to="/scan">Run the free scan</Link>
              <a className="btn btn-secondary" href={`mailto:${CONTACT_EMAIL}`}>Email us</a>
            </div>
          </div>
        </div>
      </section>
    </MarketingShell>
  );
}
