import { useEffect, useRef } from "react";

/**
 * PixelAnimals — a tiny pixel-art menagerie that follows the pointer.
 *
 * Three hand-plotted sprites (fox, cat, moth) walk along a strip beneath the
 * sprite turntable. Move the cursor anywhere in the Craft section and they
 * trot toward it; leave and they amble on their own. Zero dependencies,
 * integer pixel scaling, paused offscreen, static under reduced motion.
 */

const FOX = {
  colors: { "#": "#c96a2b", C: "#f4e0bf", E: "#101114", D: "#7a3b12" },
  frames: [
    [
      "..#......#..",
      "..##....##..",
      ".##########.",
      ".#E######E#.",
      ".##########.",
      "..CCCCCCCC..",
      ".DD..DD..DD.",
      ".D....D...D.",
    ],
    [
      "..#......#..",
      "..##....##..",
      ".##########.",
      ".#E######E#.",
      ".##########.",
      "..CCCCCCCC..",
      "..DD.DD.DD..",
      "..D..D..D...",
    ],
  ],
};

const CAT = {
  colors: { G: "#3f434b", E: "#fbfbf9", N: "#c4878f" },
  frames: [
    [
      ".#........#.",
      ".##......##.",
      ".GGGGGGGGGG.",
      ".GEGGGGGGEG.",
      ".GGGGGNNGGG.",
      "..GGGGGGGG..",
      "..GG.GG.GG..",
      "..GG.GG.GG..",
    ],
    [
      ".#........#.",
      ".##......##.",
      ".GGGGGGGGGG.",
      ".GEGGGGGGEG.",
      ".GGGGGNNGGG.",
      "..GGGGGGGG..",
      "...GG.GG.GG.",
      "...GG.GG.GG.",
    ],
  ],
};

const MOTH = {
  colors: { M: "#0b7451", m: "#63d2a9", E: "#101114" },
  frames: [
    [
      ".MM.......MM.",
      "MMMM.....MMMM",
      "mMMMM...MMMMm",
      ".mMMMMEMMMMm.",
      "..MMMMMMMMM..",
      "...MMMMMMM...",
    ],
    [
      ".MM.......MM.",
      "mMM.......MMm",
      "mMMM.....MMMm",
      ".MMM..E..MMM.",
      "..MMMM.MMMM..",
      "....MMMMM....",
    ],
  ],
};

const SPRITES = [
  { art: FOX, speed: 2.4, gap: -64 },
  { art: CAT, speed: 1.9, gap: 8 },
  { art: MOTH, speed: 1.5, gap: 70 },
];

export default function PixelAnimals({ hint = true }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const host = canvas.parentElement;
    const section = canvas.closest("section");
    if (!host || !section) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let scale = 4;
    let raf = 0;
    let last = 0;
    let alive = true;
    let visible = true;
    let pointer = null; // x relative to canvas, or null when outside
    let clock = 0;

    const animals = SPRITES.map((s, i) => ({
      ...s,
      x: 0,
      dir: 1,
      frame: 0,
      stepT: i * 0.37,
      hopT: 0,
      home: 0.2 + i * 0.26,
      wanderTo: 0.5,
      wanderT: i * 1.3,
    }));

    const artWidth = (art) => art.frames[0][0].length * scale;
    const marginFor = (a) => Math.max(artWidth(a.art) + 12, 44);

    const layout = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      dpr = Math.min(2, window.devicePixelRatio || 1);
      scale = width < 560 ? 3 : 4;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      for (let i = 0; i < animals.length; i += 1) {
        const a = animals[i];
        const m = marginFor(a);
        if (!a.x) a.x = m + (width - 2 * m) * a.home;
        a.x = Math.min(width - m, Math.max(m, a.x));
        a.wanderTo = marginFor(a) + Math.random() * Math.max(1, width - 2 * marginFor(a));
      }
      draw();
    };

    const drawSprite = (a, time) => {
      const sp = a.art;
      const grid = sp.frames[a.frame];
      const rows = grid.length;
      const cols = grid[0].length;
      const w = cols * scale;
      const ground = height - 12;
      let y = ground - rows * scale;

      if (a.art === MOTH) {
        // The moth hovers: float above the baseline with a slow sine bob.
        y = ground - rows * scale - 24 + Math.sin(time * 3.1 + a.stepT * 6) * 5;
      } else if (a.hopT > 0) {
        // Little hop when the pointer sits next to the animal.
        const t = a.hopT;
        y -= Math.sin(Math.PI * (1 - t)) * 7;
      }

      const x = Math.round(a.x - w / 2);
      const yy = Math.round(y);
      const mirror = a.dir < 0;

      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const ch = grid[r][c];
          if (ch === ".") continue;
          const color = sp.colors[ch];
          if (!color) continue;
          const col = mirror ? cols - 1 - c : c;
          ctx.fillStyle = color;
          ctx.fillRect(x + col * scale, yy + r * scale, scale, scale);
        }
      }
    };

    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.imageSmoothingEnabled = false;

      // Hairline ground rule, dashed like a print baseline.
      ctx.fillStyle = "rgba(16, 17, 20, 0.10)";
      const ground = height - 12;
      for (let x = 0; x < width; x += 8) ctx.fillRect(x, ground, 4, 1);

      // Draw far-to-near: moth behind, then fox, then cat.
      const order = [animals[2], animals[0], animals[1]];
      for (let i = 0; i < order.length; i += 1) {
        if (order[i]) drawSprite(order[i], clock);
      }
    };

    const STEP_MS = 130;

    const update = (dt) => {
      clock += dt;
      for (let i = 0; i < animals.length; i += 1) {
        const a = animals[i];
        const m = marginFor(a);
        const min = m;
        const max = Math.max(m + 1, width - m);
        let target;
        let speed = a.speed;

        if (pointer !== null && finePointer && !reduce) {
          target = Math.min(max, Math.max(min, pointer + a.gap));
          speed *= 1.5;
        } else {
          a.wanderT -= dt;
          if (a.wanderT <= 0) {
            a.wanderTo = min + Math.random() * (max - min);
            a.wanderT = 2.4 + Math.random() * 3.2;
          }
          target = a.wanderTo;
          speed *= 0.55;
        }

        const dx = target - a.x;
        const moving = Math.abs(dx) > 2;
        if (moving) {
          const dir = dx > 0 ? 1 : -1;
          if (dir !== a.dir) {
            a.dir = dir;
            a.stepT = 0;
          }
          a.x += dir * Math.min(Math.abs(dx), speed * dt * 60);
          a.stepT += dt;
          const nextFrame = Math.floor(a.stepT / (STEP_MS / 1000)) % 2;
          a.frame = nextFrame;
        } else {
          // Settled: idle frame, and a periodic hop for the ground animals.
          a.frame = 0;
          if (a.art !== MOTH) {
            a.idleT = (a.idleT || 0) + dt;
            if (a.idleT > 1.7 && a.hopT <= 0) {
              a.idleT = 0;
              a.hopT = 1;
            }
          }
        }

        if (a.hopT > 0) {
          a.hopT -= dt * 3.4;
          if (a.hopT <= 0) a.hopT = 0;
        }
      }
    };

    const tick = (now) => {
      if (!alive) return;
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
      last = now;
      update(dt);
      draw();
      if (visible) raf = requestAnimationFrame(tick);
      else raf = 0;
    };

    const start = () => {
      if (raf || reduce || !alive) return;
      last = 0;
      raf = requestAnimationFrame(tick);
    };

    const stop = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };

    const onMove = (event) => {
      const rect = canvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      if (x < -160 || x > rect.width + 160) {
        pointer = null;
        return;
      }
      pointer = x;
    };

    const onLeave = () => {
      pointer = null;
    };

    layout();

    let ro = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(layout);
      ro.observe(host);
    } else {
      window.addEventListener("resize", layout);
    }

    let io = null;
    if (typeof IntersectionObserver !== "undefined" && !reduce) {
      io = new IntersectionObserver(
        (entries) => {
          visible = entries[0] ? entries[0].isIntersecting : true;
          if (visible) start();
          else stop();
        },
        { rootMargin: "120px 0px" }
      );
      io.observe(canvas);
    }

    if (!reduce) {
      if (finePointer) {
        section.addEventListener("pointermove", onMove, { passive: true });
        section.addEventListener("pointerleave", onLeave, { passive: true });
      }
      start();
    }

    return () => {
      alive = false;
      stop();
      if (ro) ro.disconnect();
      else window.removeEventListener("resize", layout);
      if (io) io.disconnect();
      section.removeEventListener("pointermove", onMove);
      section.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return (
    <div className="pixel-pets" data-reveal>
      <canvas
        ref={canvasRef}
        className="pixel-pets-canvas"
        aria-hidden="true"
      />
      {hint ? (
        <p className="pixel-pets-hint">The pixel menagerie follows your cursor.</p>
      ) : null}
    </div>
  );
}
