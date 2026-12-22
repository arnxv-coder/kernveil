/*
 * MockSite — an illustrative mock of a small website (example.com).
 * Purely presentational: it shows a browser chrome, a nav, a hero line,
 * three placeholder cards, an exposed config.json file, a plain-English
 * explanation and the next step. The "Example" label is rendered by the
 * parent so the mock is always presented as an example, not a real scan.
 * stage: "scan" | "identify" | "explain" | "next" — controls which of the
 * scan/file/explain/next elements are visible.
 */
export default function MockSite({ stage = "next" }) {
  const showFile = stage !== "scan";
  const showExplain = stage === "explain" || stage === "next";
  const showNext = stage === "next";
  return (
    <div className="mock-site" role="img" aria-label="Example: a small mock website with an exposed config.json file">
      <div className="mock-browser" aria-hidden="true">
        <span className="mock-dot" />
        <span className="mock-dot" />
        <span className="mock-dot" />
        <span className="mock-url">example.com</span>
      </div>
      <nav className="mock-nav" aria-hidden="true">Home · Features · Pricing · Contact</nav>
      <div className="mock-hero">Acme Retail — shop smarter</div>
      <div className="mock-cards" aria-hidden="true">
        <div className="mock-card" />
        <div className="mock-card" />
        <div className="mock-card" />
      </div>
      {showFile && (
        <div className="mock-file is-weak">
          <span>config.json</span>
          <span className="mock-flag">EXPOSED</span>
        </div>
      )}
      {showExplain && (
        <p className="mock-explain">This file is reachable without a login, so anyone on the internet can read it.</p>
      )}
      {showNext && (
        <p className="mock-next">Next step: remove config.json from the web root, then re-scan.</p>
      )}
      <div className="mock-scan" aria-hidden="true">
        <div className="mock-scan-bar" />
      </div>
    </div>
  );
}
