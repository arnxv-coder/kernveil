import { useEffect } from "react";

const SITE = "https://kernscan.in";

// Routes that must stay out of search results: account, billing and the demo
// workspace are either personal or thin, and indexing them only creates noise.
const PRIVATE_PREFIXES = ["/checkout", "/login", "/register", "/dashboard", "/admin", "/demo"];

export function isPrivatePath(path = "") {
  return PRIVATE_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(`${prefix}-`));
}

function ensureMeta(selector, attrs) {
  let el = document.head.querySelector(selector);
  if (!el) {
    el = document.createElement("meta");
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    document.head.appendChild(el);
  }
  return el;
}

// Per-route title, description, robots, canonical, Open Graph and Twitter tags
// for the SPA. Values are restored on unmount so going back to the landing
// page keeps its own metadata. Private routes automatically become noindex.
export function usePageMeta(title, description, pathname) {
  useEffect(() => {
    const path = pathname ?? window.location.pathname;
    const clean = path === "/" ? "/" : path.replace(/\/$/, "");
    const url = SITE + clean;
    const privateRoute = isPrivatePath(path);
    const robots = privateRoute ? "noindex, nofollow" : "index, follow, max-image-preview:large";

    const twitterTitle = ensureMeta('meta[name="twitter:title"]', { name: "twitter:title" });
    const twitterDesc = ensureMeta('meta[name="twitter:description"]', { name: "twitter:description" });
    const twitterCard = ensureMeta('meta[name="twitter:card"]', { name: "twitter:card", content: "summary_large_image" });

    const targets = [
      [document.querySelector('meta[name="description"]'), "content", description],
      [document.querySelector('meta[name="robots"]'), "content", robots],
      [document.querySelector('meta[property="og:title"]'), "content", title],
      [document.querySelector('meta[property="og:description"]'), "content", description],
      [document.querySelector('meta[property="og:url"]'), "content", url],
      [document.querySelector('meta[property="og:type"]'), "content", "website"],
      [twitterTitle, "content", title],
      [twitterDesc, "content", description],
      [twitterCard, "content", "summary_large_image"],
      [document.querySelector('link[rel="canonical"]'), "href", privateRoute ? null : url],
    ];

    const prevTitle = document.title;
    if (title) document.title = title;

    const restore = [];
    for (const [el, attr, value] of targets) {
      if (!el || value == null) continue;
      restore.push([el, attr, el.getAttribute(attr)]);
      el.setAttribute(attr, value);
    }
    // Private pages drop the canonical so they never claim to be the homepage.
    const canonical = document.querySelector('link[rel="canonical"]');
    let removedCanonical = false;
    if (privateRoute && canonical) {
      canonical.remove();
      removedCanonical = true;
    }

    return () => {
      document.title = prevTitle;
      if (removedCanonical && canonical) document.head.appendChild(canonical);
      for (const [el, attr, value] of restore.reverse()) {
        if (value === null) el.removeAttribute(attr);
        else el.setAttribute(attr, value);
      }
    };
  }, [title, description, pathname]);
}
