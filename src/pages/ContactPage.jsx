import { Link } from "react-router-dom";
import MarketingShell from "../components/MarketingShell.jsx";
import { CONTACT_EMAIL } from "../lib/plans-ui.js";
import { usePageMeta } from "../lib/usePageMeta.js";

export default function ContactPage() {
  usePageMeta(
    "Contact - kernscan",
    "Talk to the people who built kernscan: plan upgrades, billing, scan questions or anything else - one email address, a human answers."
  );

  return (
    <MarketingShell>
      <section className="page-hero">
        <div className="container">
          <p className="eyebrow">Contact</p>
          <h1 className="page-title">Talk to the people who built it.</h1>
          <p className="page-lede">
            The free scan works today. Paid plans and monitoring are set up online - choose a
            plan to check out.
          </p>
        </div>
      </section>

      <section className="section page-section">
        <div className="container">
          <div className="contact-card">
            <p className="contact-label mono">Email</p>
            <a className="contact-mail" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
            <p className="contact-note">
              Tell us the plan you want (Essential ₹299, Premium ₹399 or Elite ₹499 per month) and
              choose a plan to check out; the plan is attached to your email after the
              payment. Scan questions, false positives and
              deletion requests go to the same address.
            </p>
            <div className="contact-actions">
              <Link className="btn btn-primary" to="/pricing">See the plans</Link>
              <Link className="btn btn-secondary" to="/scan">Run a free scan first</Link>
            </div>
          </div>
        </div>
      </section>
    </MarketingShell>
  );
}
