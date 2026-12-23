/* ============================================================
   Kernveil - color theme (dark default, light opt-in)
   Stored on <html data-theme="light">; absence means dark.
   Only the marketing pages react to it (see marketing.css 15).
   ============================================================ */
import { useEffect, useState } from "react";

const KEY = "kernveil.theme";

export function getTheme() {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function syncChrome(theme) {
  // Browser UI colour follows the marketing canvas.
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "light" ? "#f6f5f1" : "#0a0a0b");
  const brand = document.querySelector('meta[name="msapplication-navbutton-color"]');
  if (brand) brand.setAttribute("content", theme === "light" ? "#f6f5f1" : "#0a0a0b");
}

export function applyTheme(theme) {
  const next = theme === "light" ? "light" : "dark";
  const root = document.documentElement;
  if (next === "light") root.dataset.theme = "light";
  else delete root.dataset.theme;
  syncChrome(next);
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* private mode: theme still applies for this page view */
  }
  window.dispatchEvent(new Event("kernveil:theme"));
}

/* Called once before React renders; also mirrors the inline script in index.html. */
export function initTheme() {
  let saved = "dark";
  try {
    saved = localStorage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {
    saved = "dark";
  }
  if (saved === "light") document.documentElement.dataset.theme = "light";
  syncChrome(saved);
}

export function useTheme() {
  const [theme, setTheme] = useState(getTheme);
  useEffect(() => {
    const sync = () => setTheme(getTheme());
    window.addEventListener("kernveil:theme", sync);
    // Another tab changed the preference.
    const onStorage = (e) => {
      if (e.key !== KEY) return;
      if (e.newValue === "light") document.documentElement.dataset.theme = "light";
      else delete document.documentElement.dataset.theme;
      syncChrome(e.newValue === "light" ? "light" : "dark");
      sync();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("kernveil:theme", sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return [theme, applyTheme];
}
