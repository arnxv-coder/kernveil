import { Link } from "react-router-dom";
import MarketingShell from "../components/MarketingShell.jsx";
import { CONTACT_EMAIL } from "../lib/plans-ui.js";
import { usePageMeta } from "../lib/usePageMeta.js";

export default function PrivacyPage() {
  usePageMeta(
    "Privacy - kernscan",
    "What kernscan stores and what it does not: no accounts, no tracking cookies, demo data stays in your browser, scan emails are kept only to send your report and answer follow-ups."
  );

  return (
    <MarketingShell>
      <section className="page-hero">
        <div className="container">
          <p className="eyebrow">Legal</p>
          <h1 className="page-title">Privacy</h1>
          <p className="page-lede">Short version: we collect as little as possible, we never sell it, and you can have it deleted by asking.</p>
        </div>
      </section>

      <section className="section page-section">
        <div className="container prose">
          <section>
            <h2>What we collect</h2>
            <ul>
              <li><strong>Scan data.</strong> When you run a free scan we store the domain, the report, and the email address you submit so we can send the report and follow up about that scan.</li>
              <li><strong>Rate-limit counters.</strong> Short-lived counters keyed by network address or email to stop abuse. They expire on their own.</li>
              <li><strong>Plan records.</strong> If you upgrade, we keep your email and plan so advanced scans and monitoring know what applies.</li>
            </ul>
          </section>

          <section>
            <h2>What we do not collect</h2>
            <ul>
              <li>No accounts, passwords or profiles.</li>
              <li>No tracking or advertising cookies. There is no analytics cookie either.</li>
              <li>Nothing from the demo workspace - its data is fictional, seeded in the page, and stays in your browser.</li>
            </ul>
          </section>

          <section>
            <h2>Cookies</h2>
            <p>
              One cookie only: <code>kv_token</code>, a signed, 10-minute verification code for the
              email check. It is HttpOnly, Secure and SameSite=Lax, and it holds nothing else.
            </p>
          </section>

          <section>
            <h2>Email</h2>
            <p>
              We use your address only to send your report and to follow up about that scan. Email
              delivery is handled by our mail provider. We never sell or share your address.
            </p>
          </section>

          <section>
            <h2>Retention and deletion</h2>
            <p>
              Your address and report are stored on our side so we can answer follow-ups. Reply to
              any email we send you to have your address deleted, or write to{" "}
              <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
            </p>
          </section>

          <section>
            <h2>Changes</h2>
            <p>
              kernscan is in pre-alpha, so this policy will change as the product grows. The
              current version always lives on this page.
            </p>
          </section>

          <p className="prose-back">
            <Link to="/">← Back to the site</Link> · <Link to="/terms">Terms of use</Link>
          </p>
        </div>
      </section>
    </MarketingShell>
  );
}
