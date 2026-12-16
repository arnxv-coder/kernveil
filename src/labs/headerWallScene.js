// Engine C scene for the Header Wall lab. Kept in a separate module so the
// vendored diagram engine and its runtime code only load when the lab mounts.
import { createEditorialStage } from "../vendor/visualize/src/studio/engine-c.ts";
import { HEADER_DEFS } from "../lib/headerWall.js";

const LOGICAL_W = 900;
const LOGICAL_H = 430;
const BY_ID = Object.fromEntries(HEADER_DEFS.map((d) => [d.id, d]));

export function mountHeaderWall(canvas) {
  const stage = createEditorialStage(canvas, {
    width: LOGICAL_W,
    height: LOGICAL_H,
    grid: 24,
    theme: "light",
  });

  let sim = { on: {}, lastBlocked: null, hover: null, reduce: false };
  let raf = 0;
  let last = 0;
  let destroyed = false;

  function sync() {
    const { on, hover, lastBlocked } = sim;
    const activeIds = new Set(["headers", "risks"]);
    const exposed = HEADER_DEFS.filter((d) => !on[d.id]);

    stage.strip("headers", {
      x: 113,
      y: 74,
      eyebrow: "Response headers",
      itemW: 110,
      itemH: 44,
      gap: 10,
      items: HEADER_DEFS.map((d) => {
        const isOn = Boolean(on[d.id]);
        return {
          id: `h_${d.id}`,
          key: d.key,
          occupied: true,
          active: isOn,
          accent: isOn ? (hover === d.id ? "cobalt" : "teal") : null,
        };
      }),
    });

    const blocked = lastBlocked && on[lastBlocked] ? BY_ID[lastBlocked] : null;
    stage.track("risks", {
      x: 118,
      y: 244,
      eyebrow: "Open paths",
      slotW: 108,
      slotH: 80,
      gap: 10,
      slots: HEADER_DEFS.length,
      evictEdge: true,
      showLinks: false,
      leftTick: "",
      rightTick: "",
      evictLabel: "blocked ↘",
      tiles: exposed.map((d) => ({
        id: `r_${d.id}`,
        key: d.risk,
        sublabel: d.riskNote,
        state: "active",
        accent: hover === d.id ? "cobalt" : "ember",
      })),
      evictedTiles: blocked
        ? [
            {
              id: `r_${blocked.id}`,
              key: blocked.risk,
              sublabel: "blocked",
              state: "evicting",
              accent: "teal",
            },
          ]
        : [],
    });

    for (const d of exposed) {
      const id = `arc_${d.id}`;
      activeIds.add(id);
      stage.arcLink(id, {
        from: `h_${d.id}`,
        to: `r_${d.id}`,
        active: true,
        pulse: hover === d.id && !sim.reduce,
        accent: hover === d.id ? "cobalt" : "ember",
        pulseSpeed: 0.55,
      });
    }

    stage.removeMissing(activeIds);
  }

  function frame(now) {
    if (destroyed) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now;
    stage.render(dt);
    raf = requestAnimationFrame(frame);
  }

  function start() {
    if (!raf && !destroyed) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  }

  function stop() {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  function settle() {
    for (let i = 0; i < 100; i += 1) stage.render(1 / 30);
  }

  sync();
  settle();

  return {
    setSim(next) {
      sim = { ...sim, ...next };
      sync();
      if (sim.reduce) settle();
    },
    resize() {
      stage.resize();
      if (!raf) stage.render(1 / 30);
    },
    start,
    stop,
    settle,
    destroy() {
      destroyed = true;
      stop();
      stage.destroy();
    },
  };
}
