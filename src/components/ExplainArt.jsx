/* ============================================================
   kernscan - EXPLAIN motion graphics: "how kernscan works, like I'm 5"
   A small animated storybook inside the explain modal. All marks are
   inline SVG; animation is GSAP (prefers-reduced-motion friendly).
   ============================================================ */

import { useEffect, useRef, useState } from "react";
import { gsap } from "gsap";

export default function ExplainArt({ onClose }) {
  const rootRef = useRef(null);
  const tlRef = useRef(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const tl = gsap.timeline();

    /* ---- beat 1: your website is a little house ---- */
    tl.to(".ex-house", { opacity: 1, y: 0, duration: 0.8, ease: "power3.out" }, 0)
      .to(".ex-door", { x: 0, duration: 0.4, ease: "power2.out" }, 0.35)
      .to(".ex-window", { opacity: 1, duration: 0.4 }, 0.35)
      .to(".ex-txt-1", { opacity: 1, y: 0, duration: 0.6, ease: "power2.out" }, 0.9);

    /* ---- beat 2: knock and try the windows ---- */
    tl.to(".ex-txt-1", { opacity: 0, duration: 0.3 }, 1.6)
      .to(".ex-knock", { opacity: 1, scale: 1.1, duration: 0.5, repeat: 2, yoyo: true, ease: "sine.inOut" }, 1.6)
      .to(".ex-house", { scale: 1.02, duration: 0.6, ease: "power2.out" }, 1.6)
      .to(".ex-txt-2", { opacity: 1, y: 0, duration: 0.6, ease: "power2.out" }, 2.2);

    /* ---- beat 3: found the key under the mat ---- */
    tl.to(".ex-txt-2", { opacity: 0, duration: 0.3 }, 3.0)
      .to(".ex-key", { opacity: 1, y: -14, duration: 0.5, ease: "back.out(1.7)" }, 3.0)
      .to(".ex-door", { rotation: -8, transformOrigin: "10px 46px", duration: 0.4, ease: "power2.out" }, 3.0)
      .to(".ex-txt-3", { opacity: 1, y: 0, duration: 0.6, ease: "power2.out" }, 3.6);

    /* ---- beat 4: look inside ---- */
    tl.to(".ex-txt-3", { opacity: 0, duration: 0.3 }, 4.4)
      .to(".ex-inside", { rotation: 0, duration: 0.4, ease: "power2.out" }, 4.4)
      .to(".ex-shelf", { opacity: 1, duration: 0.4, stagger: 0.08 }, 4.5)
      .to(".ex-txt-4", { opacity: 1, y: 0, duration: 0.6, ease: "power2.out" }, 5.1);

    /* ---- beat 5: flag the one to fix ---- */
    tl.to(".ex-txt-4", { opacity: 0, duration: 0.3 }, 5.9)
      .to(".ex-flag", { opacity: 1, y: -10, duration: 0.5, ease: "back.out(1.7)" }, 5.9)
      .to(".ex-badge", { scale: 1, opacity: 1, duration: 0.4, ease: "power2.out" }, 6.2)
      .to(".ex-txt-5", { opacity: 1, y: 0, duration: 0.6, ease: "power2.out" }, 6.6);

    /* ---- beat 6: re-check, stays locked ---- */
    tl.to(".ex-txt-5", { opacity: 0, duration: 0.3 }, 7.4)
      .to(".ex-check", { opacity: 1, scale: 1, rotation: 0, duration: 0.6, ease: "elastic.out(1, 0.5)" }, 7.4)
      .to(".ex-door", { rotation: 0, duration: 0.4, ease: "power2.out" }, 7.8)
      .to(".ex-txt-6", { opacity: 1, y: 0, duration: 0.6, ease: "power2.out" }, 8.4);

    /* ---- beat 7: outro ---- */
    tl.to(".ex-txt-6", { opacity: 0, duration: 0.3 }, 9.4)
      .to(".ex-stage *", { opacity: 0, duration: 0.4 }, 9.4)
      .to(".ex-txt-7", { opacity: 1, y: 0, duration: 0.6, ease: "power2.out" }, 10)
      .to(".ex-cta-group", { opacity: 1, y: 0, duration: 0.5, ease: "power2.out" }, 10.6);

    tlRef.current = tl;

    if (reduced) {
      // Jump to final static state
      tl.progress(1);
    }

    return () => tl.kill();
  }, []);

  return (
    <div className="modal-body" ref={rootRef}>
      <span className="badge badge-teal" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        <span className="dot"></span> Explanation
      </span>
      <h3 id="explain-title">How kernscan works</h3>
      <p className="ex-kicker" style={{ marginTop: 8, fontSize: "0.85rem", color: "var(--ink-2)" }}>
        Like you&rsquo;re five &mdash; no security words allowed.
      </p>

      <div className="ex-stage-wrap" aria-hidden="true">
        <div className="ex-stage" data-parallax="12">
          <svg className="ex-house" viewBox="0 0 140 110" aria-hidden="true">
            <defs>
              <linearGradient id="ex-roof" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="var(--signal)" />
                <stop offset="100%" stopColor="var(--signal-deep, var(--signal))" />
              </linearGradient>
            </defs>
            <path d="M10 70 L70 12 L130 70 Z" fill="#141418" />
            <path d="M10 70 L70 12 L130 70 Z" fill="url(#ex-roof)" opacity="0" />
            <rect x="20" y="46" width="100" height="44" rx="4" fill="#1c1c22" />
            <rect x="50" y="62" width="40" height="28" rx="2" fill="#0f1014" className="ex-door" />
            <rect x="62" y="62" width="6" height="28" fill="#b9bbc1" />
            <rect x="28" y="48" width="26" height="20" rx="1" fill="#0f1014" className="ex-window" opacity="0" />
            <rect x="86" y="48" width="26" height="20" rx="1" fill="#0f1014" className="ex-window" opacity="0" />
            <circle cx="58" cy="60" r="0" fill="none" stroke="var(--signal)" strokeWidth="2.5" className="ex-knock" opacity="0" />
            <path d="M64 52 L64 44 L68 44 L68 50 Z" fill="var(--amber)" className="ex-key" opacity="0" />
            <rect x="24" y="36" width="14" height="8" rx="1" fill="#2a2a33" className="ex-shelf" opacity="0" />
            <rect x="44" y="36" width="14" height="8" rx="1" fill="#2a2a33" className="ex-shelf" opacity="0" />
            <rect x="64" y="36" width="14" height="8" rx="1" fill="#2a2a33" className="ex-shelf" opacity="0" />
            <path d="M50 62 L50 34 L72 34 L72 62 Z" fill="#141418" className="ex-inside" transform="rotate(0 50 62)" opacity="0" />
            <rect x="82" y="24" width="16" height="10" rx="2" fill="#8a5f00" className="ex-flag" opacity="0" />
            <circle cx="88" cy="20" r="4" fill="#fff" className="ex-badge" opacity="0" />
            <path d="M62 66 L66 70 L76 60 Z" fill="none" stroke="var(--signal)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="ex-check" opacity="0" />
          </svg>
          <div className="ex-spotlight" aria-hidden="true"></div>
        </div>
      </div>

      <div className="ex-copy">
        <p className="ex-txt ex-txt-0">Your website is a little house.</p>
        <p className="ex-txt ex-txt-1">We knock on the door and try the windows.</p>
        <p className="ex-txt ex-txt-2">One window is unlocked &mdash; we found the key under the mat.</p>
        <p className="ex-txt ex-txt-3">Inside, we list everything left open.</p>
        <p className="ex-txt ex-txt-4">We mark the one to fix first.</p>
        <p className="ex-txt ex-txt-5">We re-check later to make sure it stays locked.</p>
        <p className="ex-txt ex-txt-6">That is all kernscan does.</p>
        <p className="ex-txt ex-txt-7">Run the free scan on your own domain.</p>
      </div>

      <div className="ex-cta-group">
        <button className="btn btn-primary" type="button" onClick={() => onClose()} data-magnetic data-lift-tilt>
          Check my website
        </button>
      </div>
    </div>
  );
}
