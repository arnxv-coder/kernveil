/* ============================================================
   Kernveil — overview data transitions
   ============================================================ */
import { useEffect } from "react";
import { gsap, reducedMotion, applyDataCounts } from "../lib/anim.jsx";

export function useDashboardFx(rootRef) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const REDUCED = reducedMotion();

    const ctx = gsap.context(() => {
      const gauge = root.querySelector(".dash-gauge");
      if (gauge) {
        const offset = parseFloat(gauge.getAttribute("data-offset") || "26");
        if (REDUCED) gsap.set(gauge, { strokeDashoffset: offset });
        else gsap.to(gauge, { strokeDashoffset: offset, duration: 1.6, ease: "power2.inOut", delay: 0.3 });
      }

      root.querySelectorAll(".dash-sev").forEach((b, i) => {
        const width = b.getAttribute("data-h") + "%";
        if (REDUCED) gsap.set(b, { width });
        else gsap.to(b, { width, duration: 1.1, ease: "power3.out", delay: 0.4 + i * 0.1 });
      });
    }, root);

    applyDataCounts(root);

    return () => ctx.revert();
  }, [rootRef]);
}
