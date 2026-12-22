/*
 * MockSite — an illustrative mock of a small website (example.com).
 * Purely presentational: it shows a browser chrome, a tiny storefront,
 * an exposed config.json file, a plain-English explanation and the next
 * step. The "Example" label is rendered by the parent so the mock is
 * always presented as an example, not a real scan.
 * stage: "scan" | "identify" | "explain" | "next" — controls which of the
 * scan/file/explain/next elements are visible.
 */
const PRODUCTS = [
  { name: "Aurora Lamp", price: "₹2,400" },
  { name: "Desk Mat", price: "₹900" },
  { name: "Cable Kit", price: "₹650" },
];

export default function MockSite({ stage = "next" }) {
  const showFile = stage !== "scan";
  const showExplain = stage === "explain" || stage === "next";
  const showNext = stage === "next";
  return (
    <div
      className="mock-site"
      role="img"
      aria-label="Example: a small mock storefront website with an exposed config.json file"
    >
      <div className="mock-browser" aria-hidden="true">
        <span className="mock-dot" />
        <span className="mock-dot" />
        <span className="mock-dot" />
        <span className="mock-url">example.com</span>
      </div>
      <div className="mock-page" aria-hidden="true">
        <div className="mock-nav">
          <span className="mock-logo">Acme Retail</span>
          <span>Shop</span>
          <span>About</span>
          <span>Cart</span>
        </div>
        <div className="mock-hero">
          <span className="mock-hero-title">Shop smarter.</span>
          <span className="mock-hero-sub">Everyday essentials, delivered in a day.</span>
        </div>
        <div className="mock-cards">
          {PRODUCTS.map((p) => (
            <div className="mock-card" key={p.name}>
              <span className="mock-thumb" />
              <span className="mock-item">{p.name}</span>
              <span className="mock-price">{p.price}</span>
            </div>
          ))}
        </div>
      </div>
      {showFile && (
        <div className="mock-file is-weak">
          <span className="mock-file-name">
            <span className="mock-bang" aria-hidden="true">!</span>
            config.json
          </span>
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
