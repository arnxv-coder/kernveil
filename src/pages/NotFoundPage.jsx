import { Link } from "react-router-dom";
import { BrandMark } from "../components/Icons.jsx";

/**
 * Real 404 instead of silently rendering the marketing page for every unknown
 * URL (which turns every broken link into a soft 404 for search engines).
 */
export default function NotFoundPage() {
  return (
    <div className="scan-page">
      <header className="scan-nav">
        <Link to="/" className="scan-brand">
          <BrandMark />
          <span>Kernveil</span>
        </Link>
        <Link to="/" className="scan-back">← Back to site</Link>
      </header>

      <main className="scan-main">
        <section className="scan-hero">
          <p className="scan-eyebrow">404</p>
          <h1 className="scan-title">This page doesn't exist.</h1>
          <p className="scan-lede">
            The link may be old, or the page may have moved. Nothing is broken on
            your side.
          </p>
          <p>
            <Link className="scan-go" to="/">Back to Kernveil</Link>
          </p>
        </section>
      </main>
    </div>
  );
}
