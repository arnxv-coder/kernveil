import { Link } from "react-router-dom";
import { BrandMark } from "../components/Icons.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";

/**
 * Real 404 instead of silently rendering the marketing page for every unknown
 * URL (which turns every broken link into a soft 404 for search engines).
 * The page itself must stay out of the index too: every unknown path returns
 * this same document with HTTP 200 (SPA rewrite), so it gets noindex.
 */
export default function NotFoundPage() {
  usePageMeta(
    "Page not found - kernscan",
    "That page does not exist. Scan your website or read the guides instead.",
  );
  // usePageMeta only noindexes known private prefixes; force it here.
  if (typeof document !== "undefined") {
    let robots = document.querySelector('meta[name="robots"]');
    if (!robots) {
      robots = document.createElement("meta");
      robots.setAttribute("name", "robots");
      document.head.appendChild(robots);
    }
    robots.setAttribute("content", "noindex, nofollow");
    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical) canonical.remove();
  }
  return (
    <div className="scan-page">
      <header className="scan-nav">
        <Link to="/" className="scan-brand">
          <BrandMark />
          <span>kernscan</span>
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
            <Link className="scan-go" to="/">Back to kernscan</Link>
          </p>
        </section>
      </main>
    </div>
  );
}
