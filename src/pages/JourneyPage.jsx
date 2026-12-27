import { Link } from "react-router-dom";
import MarketingShell from "../components/MarketingShell.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";

export default function JourneyPage() {
  usePageMeta(
    "Journey - kernscan",
    "The kernscan journey: from a single free scan to continuous security for every company."
  );

  return (
    <MarketingShell>
      <section className="page-hero">
        <div className="container">
          <p className="eyebrow">Journey</p>
          <h1 className="page-title">How kernscan is being built.</h1>
          <p className="page-lede">
            kernscan started as one honest question: can a founder find out what their site
            exposes in under a minute, without a security team? This page is the honest record of
            what we have shipped, what we are building next, and what we have deliberately left
            out.
          </p>
        </div>
      </section>

      <section className="section page-section">
        <div className="container prose">
          <section>
            <h2>Where we are</h2>
            <p>
              The free scanner is live. It checks a live domain for the misconfigurations attackers
              actually use - missing HTTPS, weak TLS, absent security headers, broken email
              authentication, dangling DNS records, exposed files - and explains each finding in
              plain English with the exact record we saw.
            </p>
            <p>
              Deep scans add HTTP methods, redirect chains, and subdomain exposure. Codebase scans
              run locally in the CLI and consume one advanced scan from your weekly allowance.
            </p>
          </section>

          <section>
            <h2>What shipped</h2>
            <ul>
              <li>Free website scan with a gated full report by email.</li>
              <li>Deep scan mode with a longer deadline and extra checks.</li>
              <li>Account sign-in, weekly advanced-scan allowances, and plans.</li>
              <li>CLI for Node and Python with standard, premium, and deep tiers.</li>
              <li>Documentation site at docs.kernscan.in with an llms.txt index.</li>
              <li>Security hardening: SSRF guards, Argon2id passwords, secure sessions.</li>
            </ul>
          </section>

          <section>
            <h2>What we are building next</h2>
            <ul>
              <li>Monitoring and continuous re-scanning for paid plans.</li>
              <li>Codebase scans for premium and deep tiers.</li>
              <li>More checks, better remediation guidance, and clearer priorities.</li>
              <li>Stronger delivery and recovery for reports and alerts.</li>
            </ul>
          </section>

          <section>
            <h2>What we are deliberately not doing</h2>
            <p>
              We are not building a noisy dashboard, a score-only badge, or a feature list that
              outruns the honest product. We would rather ship a small thing that works than a big
              thing that sounds impressive.
            </p>
          </section>

          <p className="prose-back">
            <Link to="/scan">Run a free scan</Link> ·{" "}
            <Link to="/about">About kernscan</Link> ·{" "}
            <a href="mailto:hello@kernscan.in">Get in touch</a>
          </p>
        </div>
      </section>
    </MarketingShell>
  );
}
