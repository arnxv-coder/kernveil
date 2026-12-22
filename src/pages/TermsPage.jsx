import { Link } from "react-router-dom";
import MarketingShell from "../components/MarketingShell.jsx";
import { CONTACT_EMAIL } from "../lib/plans-ui.js";
import { usePageMeta } from "../lib/usePageMeta.js";

export default function TermsPage() {
  usePageMeta(
    "Terms of use - Kernveil",
    "Terms for using the Kernveil demo and the free automated security scan: best-effort checks, scan only domains you are authorized to test, reports as-is."
  );

  return (
    <MarketingShell>
      <section className="page-hero">
        <div className="container">
          <p className="eyebrow">Legal</p>
          <h1 className="page-title">Terms of use</h1>
          <p className="page-lede">The plain-English rules for using the demo and the free scan.</p>
        </div>
      </section>

      <section className="section page-section">
        <div className="container prose">
          <section>
            <h2>The demo workspace</h2>
            <p>
              The interactive product preview shows fictional example data for illustration only.
              Nothing in it is a real customer, company or finding.
            </p>
          </section>

          <section>
            <h2>The free scan</h2>
            <p>
              The scan is an automated, best-effort check of publicly reachable configuration:
              HTTPS, TLS certificates, security headers, email authentication records, DNSSEC, CAA,
              MX, security.txt and exposed files. It is not a professional security assessment and
              should not be the basis for a security decision. Reports are provided as-is, without
              warranty of any kind.
            </p>
          </section>

          <section>
            <h2>Scan only what you own</h2>
            <p>
              Only scan domains you own or are authorised to test. Using the scanner against third
              parties without permission is your responsibility, not ours.
            </p>
          </section>

          <section>
            <h2>Plans</h2>
            <p>
              Paid plans are invoiced by email while online checkout is being set up. Prices are
              in INR per month and Premium or Deep scan allowances reset every 7 days. Write to{" "}
              <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> for billing questions,
              changes or cancellation.
            </p>
          </section>

          <section>
            <h2>Liability</h2>
            <p>
              To the extent permitted by law, Kernveil is not liable for any loss arising from use
              of the demo or the scan reports, including missed findings or false positives.
            </p>
          </section>

          <section>
            <h2>Changes</h2>
            <p>
              Kernveil is in pre-alpha; these terms will evolve. The current version always lives
              on this page.
            </p>
          </section>

          <p className="prose-back">
            <Link to="/">← Back to the site</Link> · <Link to="/privacy">Privacy</Link>
          </p>
        </div>
      </section>
    </MarketingShell>
  );
}
