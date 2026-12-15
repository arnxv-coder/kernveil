import { useEffect } from "react";

const SITE = "https://kernveil.vercel.app";

// Per-route title, description, canonical and Open Graph tags for the SPA.
// Values are restored on unmount so going back to the landing page keeps its
// own metadata.
export function usePageMeta(title, description, pathname) {
  useEffect(() => {
    const path = pathname ?? window.location.pathname;
    const url = SITE + (path === "/" ? "/" : path.replace(/\/$/, ""));

    const targets = [
      [document.querySelector('meta[name="description"]'), "content", description],
      [document.querySelector('meta[property="og:title"]'), "content", title],
      [document.querySelector('meta[property="og:description"]'), "content", description],
      [document.querySelector('meta[property="og:url"]'), "content", url],
      [document.querySelector('link[rel="canonical"]'), "href", url],
    ];

    const prevTitle = document.title;
    if (title) document.title = title;

    const restore = [];
    for (const [el, attr, value] of targets) {
      if (!el || value == null) continue;
      restore.push([el, attr, el.getAttribute(attr)]);
      el.setAttribute(attr, value);
    }

    return () => {
      document.title = prevTitle;
      for (const [el, attr, value] of restore.reverse()) {
        if (value === null) el.removeAttribute(attr);
        else el.setAttribute(attr, value);
      }
    };
  }, [title, description, pathname]);
}
