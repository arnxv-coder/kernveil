import { useEffect } from "react";

// Per-route title and meta description for the SPA. Values are restored on
// unmount so going back to the landing page keeps its own metadata.
export function usePageMeta(title, description) {
  useEffect(() => {
    const prevTitle = document.title;
    const meta = document.querySelector('meta[name="description"]');
    const prevDesc = meta ? meta.getAttribute("content") : null;
    if (title) document.title = title;
    if (meta && description) meta.setAttribute("content", description);
    return () => {
      document.title = prevTitle;
      if (meta && prevDesc !== null) meta.setAttribute("content", prevDesc);
    };
  }, [title, description]);
}
