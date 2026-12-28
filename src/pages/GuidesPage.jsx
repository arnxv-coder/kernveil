import { useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import MarketingShell from "../components/MarketingShell.jsx";
import { GUIDES, GUIDES_UPDATED, getGuide } from "../data/guides.js";
import { usePageMeta } from "../lib/usePageMeta.js";

const SITE = "https://kernscan.in";
const ORG = { "@type": "Organization", "@id": `${SITE}/#org`, name: "kernscan", url: `${SITE}/` };

// Structured data is page-scoped: injected on mount and removed on unmount so
// the landing page's own graph is never left behind on another route.
function useJsonLd(id, data) {
  useEffect(() => {
    if (!data) return undefined;
    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.id = id;
    script.textContent = JSON.stringify(data);
    document.head.appendChild(script);
    return () => script.remove();
  }, [id, data]);
}

function faqLd(faqs, pageUrl) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "@id": `${pageUrl}#faq`,
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };
}

function breadcrumbLd(items) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      item: SITE + it.path,
    })),
  };
}

function GuidesIndex() {
  const path = "/guides";
  usePageMeta(
    "Website security guides in plain English - kernscan",
    "Short, practical guides to security headers, SPF/DKIM/DMARC, exposed .env and .git files, and reading a security scan report."
  );
  useJsonLd(
    "ld-guides",
    {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "CollectionPage",
          "@id": `${SITE}${path}#page`,
          name: "kernscan guides",
          url: `${SITE}${path}`,
          isPartOf: { "@id": `${SITE}/#site` },
          mainEntity: {
            "@type": "ItemList",
            itemListElement: GUIDES.map((g, i) => ({
              "@type": "ListItem",
              position: i + 1,
              url: `${SITE}/guides/${g.slug}`,
              name: g.title,
            })),
          },
        },
        breadcrumbLd([
          { name: "Home", path: "/" },
          { name: "Guides", path },
        ]),
      ],
    }
  );

  return (
    <MarketingShell>
      <section className="page-hero">
        <div className="container">
          <p className="eyebrow">Guides</p>
          <h1 className="page-title">Security answers, without the jargon.</h1>
          <p className="page-lede">
            Short, practical guides to the misconfigurations that actually cost small teams money:
            missing headers, spoofable email, leaked files and confusing scan reports. Every guide
            is written to be read on its own.
          </p>
        </div>
      </section>

      <section className="section page-section guides-section">
        <div className="container">
          <div className="guides-grid">
            {GUIDES.map((g, i) => (
              <article className="guide-card" key={g.slug} data-reveal>
                <span className="guide-card-num">{String(i + 1).padStart(2, "0")}</span>
                <h2 className="guide-card-title">
                  <Link to={`/guides/${g.slug}`}>{g.title}</Link>
                </h2>
                <p className="guide-card-lede">{g.lede}</p>
                <p className="guide-card-meta">
                  {g.readMins} min read · Updated {GUIDES_UPDATED}
                </p>
                <span className="guide-card-more" aria-hidden="true">
                  Read guide →
                </span>
              </article>
            ))}
          </div>

          <div className="guides-cta">
            <div>
              <h2>Want to see these checks on your own domain?</h2>
              <p>The 11 standard checks are free, unlimited and need no signup.</p>
            </div>
            <Link className="btn btn-primary" to="/scan">
              Run a free scan
            </Link>
          </div>
        </div>
      </section>
    </MarketingShell>
  );
}

function GuideArticle({ guide }) {
  const path = `/guides/${guide.slug}`;
  const url = `${SITE}${path}`;
  usePageMeta(guide.seoTitle, guide.description, path);
  useJsonLd("ld-guides", {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        "@id": `${url}#article`,
        headline: guide.title,
        description: guide.description,
        datePublished: guide.date,
        dateModified: guide.date,
        inLanguage: "en",
        author: ORG,
        publisher: ORG,
        mainEntityOfPage: url,
        image: `${SITE}/og.png`,
      },
      faqLd(guide.faqs, path),
      breadcrumbLd([
        { name: "Home", path: "/" },
        { name: "Guides", path: "/guides" },
        { name: guide.title, path },
      ]),
    ],
  });

  const others = GUIDES.filter((g) => g.slug !== guide.slug);

  return (
    <MarketingShell>
      <section className="page-hero guide-hero">
        <div className="container">
          <nav className="guide-crumbs" aria-label="Breadcrumb">
            <Link to="/guides">Guides</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{guide.title}</span>
          </nav>
          <h1 className="page-title">{guide.title}</h1>
          <p className="page-lede">{guide.lede}</p>
          <p className="guide-byline">
            By kernscan · {guide.readMins} min read · Updated {GUIDES_UPDATED}
          </p>
        </div>
      </section>

      <section className="section page-section">
        <div className="container prose guide-article">
          {guide.sections.map((s) => (
            <section key={s.id} id={s.id} aria-labelledby={`${s.id}-h`}>
              <h2 id={`${s.id}-h`}>{s.h}</h2>
              {s.paras.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
              {s.list && (
                <ul>
                  {s.list.map((li) => (
                    <li key={li}>{li}</li>
                  ))}
                </ul>
              )}
              {s.code && (
                <figure className="guide-code">
                  <figcaption>{s.code.label}</figcaption>
                  <pre>
                    <code>{s.code.text}</code>
                  </pre>
                </figure>
              )}
              {s.note && <p className="guide-note">{s.note}</p>}
            </section>
          ))}

          <section aria-labelledby="quick-answers">
            <h2 id="quick-answers">Quick answers</h2>
            {guide.faqs.map((f) => (
              <div className="guide-faq" key={f.q}>
                <h3>{f.q}</h3>
                <p>{f.a}</p>
              </div>
            ))}
          </section>

          <aside className="guides-cta" aria-label="Scan your site">
            <div>
              <h2>{guide.cta}</h2>
              <p>Free standard scan, no signup. Premium and Deep scans add more checks.</p>
            </div>
            <Link className="btn btn-primary" to="/scan">
              Scan my website
            </Link>
          </aside>

          <section aria-labelledby="more-guides">
            <h2 id="more-guides">More guides</h2>
            <ul className="guide-more">
              {others.map((g) => (
                <li key={g.slug}>
                  <Link to={`/guides/${g.slug}`}>{g.title}</Link>
                  <span>{g.readMins} min read</span>
                </li>
              ))}
            </ul>
          </section>

          <p className="prose-back">
            <Link to="/guides">← All guides</Link> · <Link to="/scan">Run a free scan</Link>
          </p>
        </div>
      </section>
    </MarketingShell>
  );
}

export default function GuidesPage() {
  const { slug } = useParams();
  const guide = slug ? getGuide(slug) : null;
  if (slug && !guide) {
    return (
      <MarketingShell>
        <section className="page-hero">
          <div className="container">
            <p className="eyebrow">Guides</p>
            <h1 className="page-title">That guide does not exist.</h1>
            <p className="page-lede">
              It may have been renamed. Browse <Link to="/guides">all guides</Link> instead.
            </p>
          </div>
        </section>
      </MarketingShell>
    );
  }
  return guide ? <GuideArticle guide={guide} /> : <GuidesIndex />;
}
