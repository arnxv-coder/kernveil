import { useEffect, useRef } from "react";

/**
 * HalftoneHover — a print-style halftone dot field that answers the pointer.
 *
 * A grid of dots is drawn on a canvas behind the parent's content. Dots swell
 * as the pointer approaches, then settle back to a fine grain when it leaves.
 * Zero dependencies, DPR-aware, static under prefers-reduced-motion.
 *
 * Props:
 *   spacing  — CSS px between dot centers (default 13)
 *   radius   — pointer influence radius in CSS px (default 150)
 *   base     — idle dot radius (default 0.7)
 *   peak     — dot radius at the pointer (default 4.2)
 *   color    — any CSS color (default currentColor)
 *   opacity  — idle dot opacity (default 0.28)
 */
export default function HalftoneHover({
  spacing = 13,
  radius = 150,
  base = 0.7,
  peak = 4.2,
  color = "currentColor",
  opacity = 0.28,
  className = "",
}) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const host = canvas.parentElement;
    if (!host) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let dots = [];
    let pointer = null; // { x, y, t } in CSS px
    let energy = 0;
    let raf = 0;
    let alive = true;

    const resize = () => {
      const rect = host.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = width + "px";
      canvas.style.height = height + "px";

      const cols = Math.ceil(width / spacing) + 1;
      const rows = Math.ceil(height / spacing) + 1;
      dots = new Array(cols * rows);
      let i = 0;
      for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < cols; col += 1) {
          // Stagger alternate rows so the field reads as print, not a grid.
          const x = col * spacing + (row % 2 ? spacing * 0.5 : 0);
          const y = row * spacing;
          dots[i] = { x, y, w: 0.62 + ((col * 7 + row * 13) % 5) * 0.09 };
          i += 1;
        }
      }
      draw();
    };

    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = color;

      const px = pointer ? pointer.x : -9999;
      const py = pointer ? pointer.y : -9999;
      const r2 = radius * radius;

      for (let i = 0; i < dots.length; i += 1) {
        const d = dots[i];
        let infl = 0;
        if (energy > 0.001) {
          const dx = d.x - px;
          const dy = d.y - py;
          const dist2 = dx * dx + dy * dy;
          if (dist2 < r2) {
            const t = 1 - Math.sqrt(dist2) / radius;
            infl = t * t * (3 - 2 * t) * energy; // smoothstep falloff
          }
        }
        const r = (base + (peak - base) * infl) * d.w;
        const a = opacity + (1 - opacity) * infl * 0.55;
        ctx.globalAlpha = a;
        ctx.beginPath();
        ctx.arc(d.x, d.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const tick = () => {
      if (!alive) return;
      if (pointer) energy = Math.min(1, energy + 0.14);
      else energy = Math.max(0, energy - 0.07);
      draw();
      if (pointer || energy > 0.001) raf = requestAnimationFrame(tick);
      else raf = 0;
    };

    const wake = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };

    const onMove = (event) => {
      const rect = host.getBoundingClientRect();
      pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      wake();
    };

    const onLeave = () => {
      pointer = null;
      wake();
    };

    resize();

    let ro = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(resize);
      ro.observe(host);
    } else {
      window.addEventListener("resize", resize);
    }

    if (!reduce && finePointer) {
      host.addEventListener("pointermove", onMove, { passive: true });
      host.addEventListener("pointerleave", onLeave, { passive: true });
    }

    return () => {
      alive = false;
      if (raf) cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
      else window.removeEventListener("resize", resize);
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
    };
  }, [spacing, radius, base, peak, color, opacity]);

  return (
    <canvas
      ref={canvasRef}
      className={`halftone-hover ${className}`.trim()}
      aria-hidden="true"
    />
  );
}
