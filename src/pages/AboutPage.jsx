import { Link } from "react-router-dom";
import MarketingShell from "../components/MarketingShell.jsx";
import { CONTACT_EMAIL } from "../lib/plans-ui.js";
import { usePageMeta } from "../lib/usePageMeta.js";

export default function AboutPage() {
  usePageMeta(
    "About - kernscan",
    "kernscan makes strong, continuous security understandable and attainable for every company, not just those with a security team."
  );

  return (
    <MarketingShell>
      <section className="page-hero">
        <div className="container">
          <p className="eyebrow">About</p>
          <h1 className="page-title">Security shouldn't need a security team.</h1>
          <p className="page-lede">
            kernscan exists to make strong, continuous security understandable and attainable for
            every company - not just those with a dedicated security department.
          </p>
        </div>
      </section>

      <section className="section page-section">
        <div className="container prose">
          <section>
            <h2>What kernscan is</h2>
            <p>
              One real product: a scanner that checks your live domain for the misconfigurations
              attackers actually use - missing HTTPS, weak TLS, absent security headers, broken
              email authentication, dangling DNS records, exposed files - and explains each finding
              in plain English with the exact record we saw.
            </p>
          </section>

          <section>
            <h2>Why it exists</h2>
            <p>
              Most security tools assume you already have a security team: dashboards built for
              analysts and findings written in jargon. kernscan is the opposite - a clear "what
              matters first" answer for founders and developers, without a dashboard full of noise.
            </p>
          </section>

          <section>
            <h2>Where we are</h2>
            <p>
              Pre-alpha. The free scanner is live; monitoring and paid plans are being rolled out
              by hand. We would rather ship a small honest product than a big vague one.
            </p>
          </section>

          <p className="prose-back">
            <Link to="/scan">Run a free scan</Link> ·{" "}
            <a href={`mailto:${CONTACT_EMAIL}`}>Get in touch</a>
          </p>
        </div>
      </section>
    </MarketingShell>
  );
}
