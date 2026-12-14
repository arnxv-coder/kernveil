/* ============================================================
   Kernveil — marketing page animations (GSAP + Motion) for React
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
    initMagnetic(root);
    initCardLights(root);

    /* ---------- reduced motion: set final states, skip animation ---------- */
    function reducedPath() {
      gsap.set(
        "[data-hero-copy] [data-reveal], [data-hero-line], [data-hero-sub], [data-hero-cta], [data-hero-note], .hero-console, .hero-ledger",
        { opacity: 1, y: 0, filter: "blur(0px)" }
      );
    }

    if (REDUCED) {
      reducedPath();
      return () => {
        disposeHeader && disposeHeader();
      };
    }

    /* ---------- 1. Hero entrance timeline ---------- */
    // The headline lands first and holds; everything else follows after it.
    function heroIntro() {
      gsap
        .timeline({ delay: 0.15 })
        .fromTo(
          "[data-hero-copy] .hero-title .line",
          { yPercent: 34, opacity: 0, rotate: 0.001 },
          { yPercent: 0, opacity: 1, duration: 1.1, ease: "power4.out", stagger: 0.14, clearProps: "transform" },
          0
        )
        .fromTo(
          "[data-hero-sub], [data-hero-cta], [data-hero-note], .hero-console, .hero-ledger",
          { opacity: 0, y: 24, filter: "blur(8px)" },
          { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.75, ease: "power3.out", stagger: 0.1 },
          0.55
        )
        .fromTo(".hero-bg", { opacity: 0 }, { opacity: 0.85, duration: 0.8, ease: "power1.out" }, 0.4);
    }

    /* ---------- 1b. Hero pointer parallax (depth, x-axis only) ---------- */
    function heroParallax() {
      if (!finePointer) return () => {};
      const hero = root.querySelector(".hero");
      if (!hero) return () => {};
      const targets = [
        [root.querySelector(".hero-grid"), 16],
        [root.querySelector(".hero-console"), -8],
      ]
        .filter(([el]) => el)
        .map(([el, depth]) => ({ x: gsap.quickTo(el, "x", { duration: 0.6, ease: "power2.out" }), depth }));
      if (!targets.length) return () => {};

      const onMove = (e) => {
        const r = hero.getBoundingClientRect();
        const nx = (e.clientX - r.left) / r.width - 0.5;
        targets.forEach((t) => t.x(nx * t.depth));
      };
      hero.addEventListener("pointermove", onMove);
      return () => hero.removeEventListener("pointermove", onMove);
    }

    /* ---------- 1c. Hero console loop (typewriter) ---------- */
    function heroConsole() {
      const promptEl = root.querySelector(".hero-console .hero-prompt");
      const statusEl = root.querySelector(".hero-console .hero-status");
      if (!promptEl || !statusEl) return () => {};

      const domains = ["yourdomain.com", "acme-retail.com", "api.staging.io"];
      const timers = [];
      let disposed = false;
      let index = 0;

      const later = (fn, ms) => {
        timers.push(
          setTimeout(() => {
            if (!disposed) fn();
          }, ms)
        );
      };

      const next = () => {
        const domain = domains[index % domains.length];
        index += 1;
        const base = "$ kernveil scan ";
        promptEl.textContent = base;
        statusEl.textContent = "";
        let n = 0;
        const typeChar = () => {
          n += 1;
          promptEl.textContent = base + domain.slice(0, n);
          if (n < domain.length) {
            later(typeChar, 55);
          } else {
            later(() => {
              statusEl.textContent = "running 11 checks";
            }, 250);
            later(() => {
              statusEl.textContent = "3 findings · report sent";
            }, 1500);
            later(next, 4200);
          }
        };
        typeChar();
      };

      next();
      return () => {
        disposed = true;
        timers.forEach(clearTimeout);
      };
    }

    /* ---------- 2. Scroll choreography ---------- */
    function scrollFX() {
      gsap.to(".hero-bg", {
        y: 130,
        opacity: 0.45,
        ease: "none",
        scrollTrigger: { trigger: ".hero", start: "top top", end: "bottom top", scrub: true },
      });

      const stepsWrap = root.querySelector("[data-steps]");
      const fill = root.querySelector("[data-step-fill]");
      if (stepsWrap && fill) {
        gsap.to(fill, {
          scaleX: 1,
          ease: "none",
          scrollTrigger: {
            trigger: stepsWrap,
            start: "top 72%",
            end: "bottom 45%",
            scrub: 0.5,
          },
        });

        $$(".step", stepsWrap).forEach((el) => {
          ScrollTrigger.create({
            trigger: el,
            start: "top 58%",
            end: "bottom 52%",
            onToggle: (self) => {
              el.classList.toggle("is-active", self.isActive);
            },
          });
        });
      }

      ScrollTrigger.create({
        trigger: ".ef-evidence",
        start: "top 85%",
        once: true,
        onEnter: () => gsap.fromTo(".ef-evidence", { y: 14 }, { y: 0, duration: 0.8, ease: "power2.out" }),
      });
    }

    const ctx = gsap.context(() => {
      heroIntro();
      scrollFX();
    }, root);
    const disposeParallax = heroParallax();
    const disposeConsole = heroConsole();

    requestAnimationFrame(() => ScrollTrigger.refresh());

    return () => {
      disposeHeader && disposeHeader();
      disposeParallax();
      disposeConsole();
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

/* ---------- magnetic buttons + cursor light cards ---------- */
function initMagnetic(root) {
  if (!finePointer || reducedMotion()) return;
  $$("[data-magnetic]", root).forEach((el) => {
    let raf = 0;
    el.addEventListener("pointermove", (e) => {
      const r = el.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        el.style.transition = "none";
        el.style.transform = `translate(${dx * 0.28}px, ${dy * 0.34}px)`;
      });
    });
    el.addEventListener("pointerleave", () => {
      cancelAnimationFrame(raf);
      el.style.transition = "transform 0.3s cubic-bezier(0.22, 1, 0.36, 1)";
      el.style.transform = "translate(0,0)";
    });
  });
}

function initCardLights(root) {
  if (!finePointer || reducedMotion()) return;
  $$(".cap-card", root).forEach((card) => {
    card.addEventListener("pointermove", (e) => {
      const r = card.getBoundingClientRect();
      card.style.setProperty("--mx", ((e.clientX - r.left) / r.width) * 100 + "%");
      card.style.setProperty("--my", ((e.clientY - r.top) / r.height) * 100 + "%");
    });
  });
}
