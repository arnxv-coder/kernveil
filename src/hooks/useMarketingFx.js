/* ============================================================
   kernscan - marketing page animations (GSAP + Motion) for React
   Scoped to a mounted subtree and torn down cleanly on unmount.
   ============================================================ */
import { useEffect } from "react";
import { gsap, ScrollTrigger, reducedMotion } from "../lib/anim.jsx";
import { $$, finePointer } from "../lib/web.js";

export function useMarketingFx(rootRef) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const REDUCED = reducedMotion();

    /* ---------- shared site-level interactions ---------- */
    const disposeHeader = setupHeaderScroll();
    setupReveals(root);
    const disposeMagnetic = initMagnetic(root);
    const disposeLights = initCardLights(root);
    const disposeCommon = () => {
      disposeHeader && disposeHeader();
      disposeMagnetic();
      disposeLights();
    };

    /* ---------- reduced motion: set final states, skip animation ---------- */
    function reducedPath() {
      gsap.set(
        "[data-hero-copy] [data-reveal], [data-hero-line], [data-hero-sub], [data-hero-cta], [data-hero-note], .hero-finding, .hero-ledger",
        { opacity: 1, y: 0, filter: "blur(0px)" }
      );
    }

    if (REDUCED) {
      reducedPath();
      return () => {
        disposeCommon();
      };
    }

    /* ---------- 1. Hero entrance timeline ---------- */
    // The headline lands first and holds; everything else follows after it.
    function heroIntro() {
      gsap
        .timeline({ delay: 0.15 })
        .fromTo(
          ".hero-title .line",
          { yPercent: 34, opacity: 0, rotate: 0.001 },
          { yPercent: 0, opacity: 1, duration: 1.1, ease: "power4.out", stagger: 0.14, clearProps: "transform" },
          0
        )
        .fromTo(
          "[data-hero-sub], [data-hero-cta], [data-hero-note], .hero-finding, .hero-ledger",
          { opacity: 0, y: 24, filter: "blur(8px)" },
          { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.75, ease: "power3.out", stagger: 0.1 },
          0.55
        )
        .fromTo(".hero-bg", { opacity: 0 }, { opacity: 0.85, duration: 0.8, ease: "power1.out" }, 0.4);
    }

    /* ---------- 2. Scroll choreography ---------- */
    function scrollFX() {
      // The guilloche backdrop is a fixed ambient layer (see marketing.css
      // ".hero-bg"): it is deliberately NOT faded out on scroll.
      ScrollTrigger.create({
        trigger: ".ef-evidence",
        start: "top 85%",
        once: true,
        onEnter: () => gsap.fromTo(".ef-evidence", { y: 14 }, { y: 0, duration: 0.8, ease: "power2.out" }),
      });

      // Hero depth parallax: every title line travels at its own speed so the
      // lettering peels apart as the product panels slide up across it.
      const heroScrub = () => ({ trigger: ".hero", start: "top top", end: "bottom top", scrub: true });
      gsap.utils.toArray(".hero-title .line").forEach((line, i) => {
        gsap.to(line, { yPercent: 8 + i * 10, ease: "none", scrollTrigger: heroScrub() });
      });
      gsap.to(".hero-sample", { y: -84, scale: 0.97, ease: "none", scrollTrigger: heroScrub() });
      gsap.to(".hero-copy", { y: -44, ease: "none", scrollTrigger: heroScrub() });
      gsap.to(".hero-ledger", { y: -18, ease: "none", scrollTrigger: heroScrub() });

      // Manifesto: the big statement lights up word by word while its section
      // holds pinned on screen (Apple / Stripe-style scrubbed typography).
      const words = gsap.utils.toArray(".manifesto-text .m-word");
      if (words.length) {
        gsap.set(words, { opacity: 0.13 });
        gsap.to(words, {
          opacity: 1,
          stagger: 0.5,
          ease: "none",
          scrollTrigger: {
            trigger: ".manifesto",
            start: "top top",
            end: "bottom bottom",
            scrub: 0.4,
          },
        });
      }
    }

    const ctx = gsap.context(() => {
      heroIntro();
      scrollFX();
    }, root);
    requestAnimationFrame(() => ScrollTrigger.refresh());

    return () => {
      disposeCommon();
      ctx.revert();
    };
  }, [rootRef]);
}

/* ---------- header compress on scroll ---------- */
function setupHeaderScroll() {
  const header = document.querySelector("#site-header");
  if (!header) return;

  // Coalesce scroll events into one write per frame, and only touch the DOM
  // when the state actually flips. Toggling a class on every scroll event
  // forces a style recalculation per event instead of per frame.
  let ticking = false;
  let solid = null;

  const apply = () => {
    ticking = false;
    const next = window.scrollY > 12;
    if (next !== solid) {
      solid = next;
      header.classList.toggle("is-solid", next);
    }
  };

  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(apply);
  };

  apply();
  window.addEventListener("scroll", onScroll, { passive: true });
  return () => window.removeEventListener("scroll", onScroll);
}

/* ---------- scroll reveals (data-reveal) ---------- */
function setupReveals(root) {
  const items = $$("[data-reveal]", root);
  if (!items.length) return;

  $$("[data-reveal-group]", root).forEach((group) => {
    $$("[data-reveal]", group).forEach((el, i) => {
      el.style.transitionDelay = Math.min(i * 30, 180) + "ms";
    });
  });

  if (reducedMotion()) {
    items.forEach((el) => el.classList.add("is-inview"));
    return;
  }

  if (!("IntersectionObserver" in window)) {
    items.forEach((el) => el.classList.add("is-inview"));
    return;
  }

  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add("is-inview");
          io.unobserve(e.target);
        }
      });
    },
    { threshold: 0.12, rootMargin: "0px 0px -7% 0px" }
  );
  items.forEach((el) => io.observe(el));
}

/* ---------- magnetic buttons ---------- */
// quickTo interpolates on the GSAP ticker (composited transforms), so the
// button glides after the cursor instead of snapping to every pointer event.
// The box is measured once per hover: getBoundingClientRect() forces layout,
// and doing it inside pointermove was the source of the choppiness.
function initMagnetic(root) {
  if (!finePointer || reducedMotion()) return () => {};
  const disposers = [];
  $$("[data-magnetic]", root).forEach((el) => {
    const xTo = gsap.quickTo(el, "x", { duration: 0.45, ease: "power3" });
    const yTo = gsap.quickTo(el, "y", { duration: 0.45, ease: "power3" });
    let rect = null;
    let raf = 0;
    let px = 0;
    let py = 0;

    const flush = () => {
      raf = 0;
      if (!rect) return;
      xTo((px - (rect.left + rect.width / 2)) * 0.28);
      yTo((py - (rect.top + rect.height / 2)) * 0.34);
    };
    const onEnter = () => {
      rect = el.getBoundingClientRect();
    };
    const onMove = (e) => {
      px = e.clientX;
      py = e.clientY;
      if (!rect) rect = el.getBoundingClientRect();
      if (!raf) raf = requestAnimationFrame(flush);
    };
    const onLeave = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      rect = null;
      xTo(0);
      yTo(0);
    };

    el.addEventListener("pointerenter", onEnter);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    disposers.push(() => {
      cancelAnimationFrame(raf);
      el.removeEventListener("pointerenter", onEnter);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      gsap.set(el, { x: 0, y: 0 });
    });
  });
  return () => disposers.forEach((dispose) => dispose());
}

/* ---------- cursor light on cards ---------- */
function initCardLights(root) {
  if (!finePointer || reducedMotion()) return () => {};
  const disposers = [];
  $$(".cap-card", root).forEach((card) => {
    let rect = null;
    let raf = 0;
    let mx = 0;
    let my = 0;
    const apply = () => {
      raf = 0;
      if (!rect) return;
      card.style.setProperty("--mx", ((mx - rect.left) / rect.width) * 100 + "%");
      card.style.setProperty("--my", ((my - rect.top) / rect.height) * 100 + "%");
    };
    const onEnter = () => {
      rect = card.getBoundingClientRect();
    };
    const onMove = (e) => {
      mx = e.clientX;
      my = e.clientY;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    const onLeave = () => {
      rect = null;
    };

    card.addEventListener("pointerenter", onEnter);
    card.addEventListener("pointermove", onMove);
    card.addEventListener("pointerleave", onLeave);
    disposers.push(() => {
      cancelAnimationFrame(raf);
      card.removeEventListener("pointerenter", onEnter);
      card.removeEventListener("pointermove", onMove);
      card.removeEventListener("pointerleave", onLeave);
    });
  });
  return () => disposers.forEach((dispose) => dispose());
}
