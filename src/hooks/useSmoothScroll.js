/* ============================================================
   kernscan - inertial smooth scrolling for the marketing pages
   Lenis drives window scroll from GSAP's ticker so ScrollTrigger,
   sticky sections and native scroll events all stay in sync.
   ============================================================ */
import { useEffect } from "react";
import Lenis from "lenis";
import { gsap, ScrollTrigger, reducedMotion } from "../lib/anim.jsx";

let active = null;

/* Other parts of the page (modals, the mobile menu) pause the scroller. */
export function getLenis() {
  return active;
}

const HEADER_OFFSET = 76;

export function useSmoothScroll() {
  useEffect(() => {
    if (reducedMotion()) return undefined;

    const lenis = new Lenis({
      duration: 1.05,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      wheelMultiplier: 1,
      touchMultiplier: 1.5,
      autoRaf: false,
      anchors: false,
    });
    active = lenis;

    const onScroll = () => ScrollTrigger.update();
    lenis.on("scroll", onScroll);

    const raf = (time) => lenis.raf(time * 1000);
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);

    /* Same-page anchor links glide to their section instead of jumping. */
    const onClick = (event) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest('a[href^="#"]') : null;
      if (!link || link.classList.contains("skip-link")) return;
      const hash = link.getAttribute("href") || "";
      const id = hash.slice(1);
      if (!id || id === "main") return;
      const target = id === "top" ? document.body : document.getElementById(id);
      if (!target) return;

      event.preventDefault();
      const top = id === "top" ? 0 : Math.max(0, target.getBoundingClientRect().top + window.scrollY - HEADER_OFFSET);

      // A menu closing on this same click restarts the scroller in a React
      // effect, so wait a frame or two for it to be running again.
      let tries = 0;
      const go = () => {
        if (lenis.isStopped && tries++ < 30) {
          requestAnimationFrame(go);
          return;
        }
        lenis.scrollTo(top, { duration: 1.15 });
        if (window.location.hash !== hash) window.history.replaceState(null, "", hash);
      };
      requestAnimationFrame(go);
    };
    document.addEventListener("click", onClick);

    return () => {
      document.removeEventListener("click", onClick);
      gsap.ticker.remove(raf);
      lenis.off("scroll", onScroll);
      lenis.destroy();
      if (active === lenis) active = null;
    };
  }, []);
}
