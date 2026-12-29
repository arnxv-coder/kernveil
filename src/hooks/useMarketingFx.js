/* ============================================================
   kernscan - marketing page animations (GSAP + Motion) for React
   Scoped to a mounted subtree and torn down cleanly on unmount.
   ============================================================ */
import { useEffect } from "react";
import { gsap, ScrollTrigger, reducedMotion } from "../lib/anim.jsx";
import { $, $$, finePointer } from "../lib/web.js";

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
    const disposeTilt = initLiftTilt(root);
    const disposeRing = initCursorRing(root);
    const disposeCommon = () => {
      disposeHeader && disposeHeader();
      disposeMagnetic();
      disposeLights();
      disposeTilt();
      disposeRing();
    };

    /* ---------- reduced motion: set final states, skip animation ---------- */
    function reducedPath() {
      gsap.set(
        "[data-hero-line], [data-hero-sub], [data-hero-cta], [data-hero-note], .hero-field",
        { opacity: 1, y: 0, filter: "blur(0px)" }
      );
      gsap.set(".seam-line", { scaleX: 1 });
      gsap.set(".seam-node", { opacity: 1, scale: 1, rotation: 45 });
    }

    if (REDUCED) {
      reducedPath();
      return () => {
        disposeCommon();
      };
    }

    /* ---------- 1. Hero entrance: the type wall rises through its mask ---------- */
    function heroIntro() {
      gsap
        .timeline({ delay: 0.12 })
        .fromTo(
          "[data-hero-line]",
          { yPercent: 112 },
          { yPercent: 0, duration: 1.05, ease: "power4.out", stagger: 0.11 },
          0
        )
        .fromTo(
          "[data-hero-sub], [data-hero-cta], [data-hero-note]",
          { opacity: 0, y: 20, filter: "blur(8px)" },
          { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.75, ease: "power3.out", stagger: 0.09 },
          0.42
        )
        .fromTo(
          ".hero-field",
          { opacity: 0 },
          { opacity: 1, duration: 1.4, ease: "power2.out" },
          0.1
        );
    }

    /* ---------- 2. Pointer: spotlight, ring drift, card tilt ---------- */
    const disposePointer = initHeroPointer(root);

    /* ---------- 3. Scroll choreography ---------- */
    function scrollFX() {
      // Page progress = scan progress: a thin emerald meter under the chrome.
      const meter = $("[data-scroll-meter]", root);
      if (meter) {
        gsap.fromTo(
          meter,
          { scaleX: 0 },
          {
            scaleX: 1,
            ease: "none",
            scrollTrigger: {
              trigger: root,
              start: "top top",
              end: "bottom bottom",
              scrub: 0.35,
              invalidateOnRefresh: true,
            },
          }
        );
      }

      // Hero depth plane: the backdrop and the WebGL contour field drift at
      // different speeds while the copy stays put, so the first screen has
      // depth without anything detaching from its layout box.
      const hero = $(".hero", root);
      if (hero) {
        const heroST = () => ({ trigger: hero, start: "top top", end: "bottom top", scrub: 0.4 });
        const heroBg = $("[data-hero-bg]", root);
        const heroField = $(".hero-field", root);
        if (heroBg) gsap.fromTo(heroBg, { y: -12 }, { y: 34, ease: "none", scrollTrigger: heroST() });
        if (heroField) {
          gsap.fromTo(
            heroField,
            { yPercent: -3, scale: 1.06 },
            { yPercent: 9, scale: 1.14, ease: "none", scrollTrigger: heroST() }
          );
        }
        // Copy fades and lifts very slightly as the hero leaves, handing over to
        // the scan-route stage instead of cutting.
        const copy = $(".hero-copy", root);
        if (copy) {
          gsap.fromTo(
            copy,
            { y: 0, opacity: 1 },
            {
              y: -42,
              opacity: 0.2,
              ease: "none",
              scrollTrigger: { trigger: hero, start: "top top", end: "bottom top", scrub: 0.4 },
            }
          );
        }

        // Hero title lines drift at staggered speeds for a parallax depth cue
        // inside the headline itself (reversible, tied to scroll).
        $$(".hero-title .line-in", root).forEach((line, i) => {
          gsap.fromTo(
            line,
            { y: 0 },
            {
              y: -10 - i * 6,
              ease: "none",
              scrollTrigger: { trigger: hero, start: "top top", end: "bottom top", scrub: 0.5 },
            }
          );
        });

        // Hero spotlight expands and fades as the section scrolls away.
        const spot = $(".hero-spot", root);
        if (spot) {
          gsap.fromTo(
            spot,
            { scale: 1, opacity: 1 },
            {
              scale: 1.6,
              opacity: 0,
              ease: "none",
              scrollTrigger: { trigger: hero, start: "top top", end: "bottom top", scrub: 0.5 },
            }
          );
        }
      }

      // Section seams: the hairline draws outward from a center node as the
      // next section's top edge crosses the viewport.
      $$(".seam", root).forEach((seam) => {
        const section = seam.parentElement;
        const line = $(".seam-line", seam);
        const node = $(".seam-node", seam);
        const seamST = () => ({ trigger: section, start: "top 98%", end: "top 60%", scrub: 0.6 });
        if (line) gsap.fromTo(line, { scaleX: 0.06 }, { scaleX: 1, ease: "none", scrollTrigger: seamST() });
        if (node) {
          gsap.fromTo(
            node,
            { scale: 0.3, opacity: 0, rotation: 0 },
            { scale: 1, opacity: 1, rotation: 45, ease: "power2.out", scrollTrigger: seamST() }
          );
        }
      });

      // Tagged blocks drift against the scroll for a quiet depth cue.
      $$("[data-parallax]", root).forEach((el) => {
        const amt = parseFloat(el.getAttribute("data-parallax")) || 24;
        gsap.fromTo(
          el,
          { y: amt },
          {
            y: -amt,
            ease: "none",
            scrollTrigger: { trigger: el, start: "top bottom", end: "bottom top", scrub: true },
          }
        );
      });

      // Scroll-linked fades: any block tagged [data-scrub-in] fades up from
      // blur as it enters the lower third and reverses if the visitor scrolls
      // back. No threshold snap, no pop.
      $$("[data-scrub-in]", root).forEach((el) => {
        gsap.fromTo(
          el,
          { opacity: 0, y: 34, filter: "blur(7px)" },
          {
            opacity: 1,
            y: 0,
            filter: "blur(0px)",
            ease: "none",
            scrollTrigger: { trigger: el, start: "top 94%", end: "top 60%", scrub: 0.5 },
          }
        );
      });

      // Section headings get a quiet scrub too: the title settles upward as the
      // section reaches reading position (reversible, tied to scroll).
      $$(".seam-section .section-title", root).forEach((title) => {
        gsap.fromTo(
          title,
          { y: 26 },
          {
            y: 0,
            ease: "none",
            scrollTrigger: { trigger: title, start: "top 96%", end: "top 68%", scrub: 0.5 },
          }
        );
      });

      // Final CTA seal: counter-rotates and rises through the section while the
      // Safeguards ledger: each row lifts and brightens into place as the
      // section reaches reading position, staggered so the list reads top-down.
      $$(".sg-item", root).forEach((item) => {
        gsap.fromTo(
          item,
          { y: 34, opacity: 0.35 },
          {
            y: 0,
            opacity: 1,
            ease: "power2.out",
            scrollTrigger: {
              trigger: item,
              start: "top 92%",
              end: "top 62%",
              scrub: 0.6,
            },
          }
        );
      });

      // Pricing ledger: cards rise in sequence, the featured plan leading.
      $$(".plan-card", root).forEach((card) => {
        gsap.fromTo(
          card,
          { y: 40, opacity: 0.4 },
          {
            y: 0,
            opacity: 1,
            ease: "power2.out",
            scrollTrigger: {
              trigger: card,
              start: "top 94%",
              end: "top 64%",
              scrub: 0.6,
            },
          }
        );
      });

      // FAQ rows: slide in from the left as the section scrolls into view.
      $$(".faq-item", root).forEach((item) => {
        gsap.fromTo(
          item,
          { x: -24, opacity: 0.4 },
          {
            x: 0,
            opacity: 1,
            ease: "power2.out",
            scrollTrigger: {
              trigger: item,
              start: "top 96%",
              end: "top 70%",
              scrub: 0.5,
            },
          }
        );
      });

      // Hero spotlight: brightens and drifts as the hero is on screen, then
      // fades out as the visitor scrolls past the first fold.
      const spot = $(".hero-spot", root);
      if (spot) {
        gsap.fromTo(
          spot,
          { opacity: 0.35, scale: 0.85, y: -12 },
          {
            opacity: 1,
            scale: 1.05,
            y: 18,
            ease: "none",
            scrollTrigger: { trigger: hero, start: "top top", end: "bottom top", scrub: 0.5 },
          }
        );
      }

      // Hero background rings: parallax drift opposite to the copy so the
      // field feels deep behind the type.
      const heroBg = $("[data-hero-bg]", root);
      if (heroBg) {
        gsap.fromTo(
          heroBg,
          { y: -24, opacity: 0.7 },
          {
            y: 36,
            opacity: 1,
            ease: "none",
            scrollTrigger: { trigger: hero, start: "top top", end: "bottom top", scrub: 0.6 },
          }
        );
      }

      // Safeguards index numerals: scale in from a small size so the ledger
      // reads top-down as the section scrolls into view.
      $$(".sg-item-index", root).forEach((idx) => {
        gsap.fromTo(
          idx,
          { scale: 0.6, opacity: 0.3 },
          {
            scale: 1,
            opacity: 1,
            ease: "power2.out",
            scrollTrigger: {
              trigger: idx,
              start: "top 94%",
              end: "top 64%",
              scrub: 0.5,
            },
          }
        );
      });

      // Pricing amounts: lift and settle as each card enters.
      $$(".plan-amount", root).forEach((amt) => {
        gsap.fromTo(
          amt,
          { y: 14, opacity: 0.5, scale: 0.92 },
          {
            y: 0,
            opacity: 1,
            scale: 1,
            ease: "power2.out",
            scrollTrigger: {
              trigger: amt,
              start: "top 94%",
              end: "top 66%",
              scrub: 0.5,
            },
          }
        );
      });

      // FAQ plus glyphs: rotate a quarter turn as the row enters.
      $$(".faq-plus", root).forEach((plus) => {
        gsap.fromTo(
          plus,
          { rotation: -90, opacity: 0.4 },
          {
            rotation: 0,
            opacity: 1,
            ease: "power2.out",
            scrollTrigger: {
              trigger: plus,
              start: "top 96%",
              end: "top 72%",
              scrub: 0.5,
            },
          }
        );
      });

      // Footer mission: fade in after the brand mark lands.
      const mission = $(".footer-mission", root);
      if (mission) {
        gsap.fromTo(
          mission,
          { y: 18, opacity: 0.4 },
          {
            y: 0,
            opacity: 1,
            ease: "none",
            scrollTrigger: {
              trigger: mission,
              start: "top bottom",
              end: "top 75%",
              scrub: 0.5,
            },
          }
        );
      }

      // Footer: drifts up gently as it enters, handing off from the CTA.
      const footer = $(".site-footer", root);
      if (footer) {
        gsap.fromTo(
          footer,
          { y: 30, opacity: 0.6 },
          {
            y: 0,
            opacity: 1,
            ease: "none",
            scrollTrigger: {
              trigger: footer,
              start: "top bottom",
              end: "top 80%",
              scrub: 0.5,
            },
          }
        );
      }

      // Hero spotlight: the accent glow follows scroll as a slow drift, so the
      // first screen keeps breathing even after the pointer leaves.
      const spotScroll = $(".hero-spot", root);
      if (spotScroll) {
        gsap.fromTo(
          spotScroll,
          { y: -18, opacity: 0.55 },
          {
            y: 22,
            opacity: 0.85,
            ease: "none",
            scrollTrigger: { trigger: hero, start: "top top", end: "bottom top", scrub: 0.6 },
          }
        );
      }

      // Hero copy: eyebrow, sub and trust line peel away at staggered rates so
      // the headline stays anchored while the supporting text drifts.
      const eyebrow = $(".hero-eyebrow", root);
      if (eyebrow) {
        gsap.fromTo(
          eyebrow,
          { y: 0, opacity: 1 },
          { y: -10, opacity: 0.5, ease: "none", scrollTrigger: { trigger: hero, start: "top top", end: "bottom top", scrub: 0.5 } }
        );
      }
      const sub = $(".hero-sub", root);
      if (sub) {
        gsap.fromTo(
          sub,
          { y: 0, opacity: 1 },
          { y: -6, opacity: 0.6, ease: "none", scrollTrigger: { trigger: hero, start: "top top", end: "bottom top", scrub: 0.5 } }
        );
      }
      const trust = $(".hero-trust", root);
      if (trust) {
        gsap.fromTo(
          trust,
          { y: 0, opacity: 1 },
          { y: -4, opacity: 0.4, ease: "none", scrollTrigger: { trigger: hero, start: "top top", end: "bottom top", scrub: 0.5 } }
        );
      }

      // Safeguards indices: the mono numerals slide right as their row lands,
      // reinforcing the top-down reading order.
      $$(".sg-item-index", root).forEach((idx) => {
        gsap.fromTo(
          idx,
          { x: 0 },
          {
            x: 10,
            ease: "none",
            scrollTrigger: { trigger: idx.parentElement, start: "top 95%", end: "top 55%", scrub: 0.6 },
          }
        );
      });

      // Pricing: the featured plan scales up slightly as it enters, the others
      // hold their place, so the recommended tier reads as the focal point.
      $$(".plan-card.is-featured", root).forEach((card) => {
        gsap.fromTo(
          card,
          { scale: 0.97, opacity: 0.7 },
          {
            scale: 1,
            opacity: 1,
            ease: "power2.out",
            scrollTrigger: { trigger: card, start: "top 95%", end: "top 60%", scrub: 0.5 },
          }
        );
      });

      // FAQ answers: subtle leftward settle so the open row feels anchored.
      $$(".faq-q-text", root).forEach((t) => {
        gsap.fromTo(
          t,
          { x: 0 },
          {
            x: 4,
            ease: "none",
            scrollTrigger: { trigger: t.closest(".faq-item"), start: "top 96%", end: "top 72%", scrub: 0.5 },
          }
        );
      });
    }

    const ctx = gsap.context(() => {
      heroIntro();
      scrollFX();
    }, root);
    requestAnimationFrame(() => ScrollTrigger.refresh());

    // Web fonts change line lengths and section heights; re-measure once they land.
    let alive = true;
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (alive) ScrollTrigger.refresh();
      });
    }

    return () => {
      alive = false;
      disposeCommon();
      disposePointer();
      ctx.revert();
    };
  }, [rootRef]);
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

  if (reducedMotion() || !("IntersectionObserver" in window)) {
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

/* ---------- header compress on scroll ---------- */
function setupHeaderScroll() {
  const header = document.querySelector("#site-header");
  if (!header) return () => {};
  const onScroll = () => {
    header.classList.toggle("is-solid", window.scrollY > 12);
  };
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });
  return () => window.removeEventListener("scroll", onScroll);
}

/* ---------- hero pointer layer: spotlight + ring drift + card tilt ---------- */
// One pointermove handler feeds CSS variables (spotlight gradient position,
// guilloche ring offset) and two GSAP quickTo interpolators for the example
// card's tilt. Work is batched into a single rAF and the hero rect is cached
// per pointerenter so scrolling while hovered cannot desync the coordinates.
function initHeroPointer(root) {
  if (!finePointer || reducedMotion()) return () => {};
  const hero = $(".hero", root);
  if (!hero) return () => {};
  const sample = $("[data-tilt]", hero);
  let rotX = null;
  let rotY = null;
  if (sample) {
    gsap.set(sample, { transformPerspective: 1100 });
    rotX = gsap.quickTo(sample, "rotationX", { duration: 0.6, ease: "power3.out" });
    rotY = gsap.quickTo(sample, "rotationY", { duration: 0.6, ease: "power3.out" });
  }

  let rect = null;
  let raf = 0;
  let px = 0;
  let py = 0;
  let nx = 0;
  let ny = 0;

  const flush = () => {
    raf = 0;
    if (!rect) return;
    hero.style.setProperty("--spot-x", `${(px - rect.left).toFixed(1)}px`);
    hero.style.setProperty("--spot-y", `${(py - rect.top).toFixed(1)}px`);
    hero.style.setProperty("--bg-px", `${(nx * 18).toFixed(2)}px`);
    hero.style.setProperty("--bg-py", `${(ny * 12).toFixed(2)}px`);
    if (rotY) rotY(nx * 2.2);
    if (rotX) rotX(-ny * 1.8);
  };

  const measure = (e) => {
    rect = hero.getBoundingClientRect();
    px = e.clientX;
    py = e.clientY;
    nx = rect.width ? (px - rect.left) / rect.width - 0.5 : 0;
    ny = rect.height ? (py - rect.top) / rect.height - 0.5 : 0;
  };

  const onEnter = (e) => {
    measure(e);
    hero.classList.add("is-lit");
    if (!raf) raf = requestAnimationFrame(flush);
  };
  const onMove = (e) => {
    if (!rect) rect = hero.getBoundingClientRect();
    px = e.clientX;
    py = e.clientY;
    nx = rect.width ? (px - rect.left) / rect.width - 0.5 : 0;
    ny = rect.height ? (py - rect.top) / rect.height - 0.5 : 0;
    if (!raf) raf = requestAnimationFrame(flush);
  };
  const onLeave = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    rect = null;
    hero.classList.remove("is-lit");
    hero.style.setProperty("--bg-px", "0px");
    hero.style.setProperty("--bg-py", "0px");
    if (rotX) rotX(0);
    if (rotY) rotY(0);
  };

  hero.addEventListener("pointerenter", onEnter);
  hero.addEventListener("pointermove", onMove);
  hero.addEventListener("pointerleave", onLeave);
  return () => {
    cancelAnimationFrame(raf);
    hero.removeEventListener("pointerenter", onEnter);
    hero.removeEventListener("pointermove", onMove);
    hero.removeEventListener("pointerleave", onLeave);
    hero.classList.remove("is-lit");
    hero.style.removeProperty("--spot-x");
    hero.style.removeProperty("--spot-y");
    hero.style.removeProperty("--bg-px");
    hero.style.removeProperty("--bg-py");
    if (rotX) rotX(0);
    if (rotY) rotY(0);
  };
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
  $$("[data-light], .cap-card", root).forEach((card) => {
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

/* ---------- lift & tilt: primary CTA leans toward the cursor ---------- */
function initLiftTilt(root) {
  if (!finePointer || reducedMotion()) return () => {};
  const disposers = [];
  $$("[data-lift-tilt]", root).forEach((el) => {
    gsap.set(el, { transformPerspective: 720, transformOrigin: "50% 50%" });
    const rx = gsap.quickTo(el, "rotationX", { duration: 0.5, ease: "power3.out" });
    const ry = gsap.quickTo(el, "rotationY", { duration: 0.5, ease: "power3.out" });
    const sc = gsap.quickTo(el, "scale", { duration: 0.4, ease: "power3.out" });
    const onMove = (e) => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const nx = (e.clientX - r.left) / r.width - 0.5;
      const ny = (e.clientY - r.top) / r.height - 0.5;
      ry(nx * 16);
      rx(-ny * 14);
    };
    const onEnter = () => sc(1.045);
    const onLeave = () => {
      rx(0);
      ry(0);
      sc(1);
    };
    el.addEventListener("pointerenter", onEnter);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    disposers.push(() => {
      el.removeEventListener("pointerenter", onEnter);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      gsap.set(el, { clearProps: "transform" });
    });
  });
  return () => disposers.forEach((dispose) => dispose());
}

/* ---------- cursor ring: a lagging ring that grows over anything clickable ---------- */
function initCursorRing(root) {
  if (!finePointer || reducedMotion()) return () => {};
  const ring = document.createElement("div");
  ring.className = "cursor-ring";
  ring.setAttribute("aria-hidden", "true");
  root.appendChild(ring);

  const pos = { x: window.innerWidth / 2, y: window.innerHeight / 2, tx: window.innerWidth / 2, ty: window.innerHeight / 2 };
  const HOT = "a, button, input, textarea, select, summary, label, [role='button'], [role='switch']";
  let raf = 0;
  let visible = false;

  const onMove = (e) => {
    if (e.pointerType && e.pointerType !== "mouse") return;
    pos.tx = e.clientX;
    pos.ty = e.clientY;
    if (!visible) {
      visible = true;
      pos.x = e.clientX;
      pos.y = e.clientY;
      ring.classList.add("is-visible");
    }
    const hot = e.target instanceof Element ? e.target.closest(HOT) : null;
    ring.classList.toggle("is-active", Boolean(hot));
  };
  const onDown = () => ring.classList.add("is-down");
  const onUp = () => ring.classList.remove("is-down");
  const onLeave = (e) => {
    if (!e.relatedTarget) {
      visible = false;
      ring.classList.remove("is-visible", "is-down");
    }
  };
  const tick = () => {
    if (visible) {
      pos.x += (pos.tx - pos.x) * 0.2;
      pos.y += (pos.ty - pos.y) * 0.2;
      ring.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0)`;
    }
    raf = requestAnimationFrame(tick);
  };

  window.addEventListener("pointermove", onMove, { passive: true });
  window.addEventListener("pointerdown", onDown, { passive: true });
  window.addEventListener("pointerup", onUp, { passive: true });
  document.documentElement.addEventListener("pointerleave", onLeave);
  raf = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerdown", onDown);
    window.removeEventListener("pointerup", onUp);
    document.documentElement.removeEventListener("pointerleave", onLeave);
    ring.remove();
  };
}
