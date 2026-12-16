import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  HEADER_DEFS,
  PRESETS,
  presetWall,
  toggleWall,
  wallCounts,
  wallStatus,
} from "../lib/headerWall.js";

/**
 * "Header Wall" lab: an interactive Engine C cutaway of the five response
 * headers a scan checks. Keys pressed on the strip mean the header is sent;
 * any missing header drops a risk tile onto the open-paths rail with a live
 * thread from the key that should have blocked it.
 */
export default function HeaderWallLab() {
  const [wall, setWall] = useState(() => presetWall("locked"));
  const [hover, setHover] = useState(null);
  const [reduce, setReduce] = useState(false);
  const [ready, setReady] = useState(false);

  const panelRef = useRef(null);
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const loopRef = useRef({ visible: false, reduce: false });
  const wallRef = useRef(wall);
  const hoverRef = useRef(hover);
  const reduceRef = useRef(reduce);
  wallRef.current = wall;
  hoverRef.current = hover;
  reduceRef.current = reduce;

  const counts = useMemo(() => wallCounts(wall), [wall]);
  const status = useMemo(() => wallStatus(wall), [wall]);
  const lockedAll = counts.open === 0;
  const bareAll = counts.open === HEADER_DEFS.length;

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduce(mq.matches);
    apply();
    mq.addEventListener?.("change", apply);
    return () => mq.removeEventListener?.("change", apply);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let scene = null;
    let ro = null;
    let io = null;
    const canvas = canvasRef.current;
    const panel = panelRef.current;
    if (!canvas || !panel) return undefined;
    // Below 1100px the DOM rail replaces the canvas, so avoid downloading or
    // running the Engine C scene where it would never be shown.
    const mq = window.matchMedia("(min-width: 1100px)");

    const syncLoop = () => {
      if (!scene) return;
      const { visible, reduce: still } = loopRef.current;
      if (visible && !still) {
        scene.start();
      } else {
        scene.stop();
        scene.settle();
      }
    };

    const teardown = () => {
      if (ro) {
        ro.disconnect();
        ro = null;
      }
      if (io) {
        io.disconnect();
        io = null;
      }
      if (scene) {
        scene.destroy();
        scene = null;
      }
      sceneRef.current = null;
      loopRef.current.visible = false;
      if (!cancelled) setReady(false);
    };

    const boot = () => {
      if (scene || cancelled || !mq.matches) return;
      import("../labs/headerWallScene.js")
        .then((mod) => {
          if (cancelled || scene || !mq.matches) return;
          scene = mod.mountHeaderWall(canvas);
          loopRef.current.reduce = reduceRef.current;
          scene.setSim({
            reduce: reduceRef.current,
            on: wallRef.current.on,
            lastBlocked: wallRef.current.lastBlocked,
            hover: hoverRef.current,
          });
          sceneRef.current = scene;
          setReady(true);

          ro = new ResizeObserver(() => scene.resize());
          ro.observe(canvas);

          io = new IntersectionObserver(
            (entries) => {
              loopRef.current.visible = Boolean(entries[0] && entries[0].isIntersecting);
              syncLoop();
            },
            { rootMargin: "120px 0px" },
          );
          io.observe(panel);
          loopRef.current.visible = true;
          syncLoop();
        })
        .catch((err) => {
          console.warn("Header wall scene failed to load", err);
        });
    };

    const apply = () => {
      if (mq.matches) boot();
      else teardown();
    };

    apply();
    mq.addEventListener?.("change", apply);

    return () => {
      cancelled = true;
      mq.removeEventListener?.("change", apply);
      teardown();
    };
    // Mount once; state is pushed to the scene by the sync effect below.
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.setSim({ on: wall.on, lastBlocked: wall.lastBlocked, hover, reduce });
    loopRef.current.reduce = reduce;
    if (loopRef.current.visible && !reduce) scene.start();
    else {
      scene.stop();
      scene.settle();
    }
  }, [wall, hover, reduce, ready]);

  const onCardHover = useCallback((id) => setHover(id), []);
  const onCardLeave = useCallback((id) => setHover((cur) => (cur === id ? null : cur)), []);

  const openDefs = HEADER_DEFS.filter((d) => !wall.on[d.id]);
  const blockedName = wall.lastBlocked ? HEADER_DEFS.find((d) => d.id === wall.lastBlocked) : null;

  return (
    <section className="headerwall" id="header-lab" aria-labelledby="header-lab-title">
      <div className="container">
        <div className="section-head" data-reveal>
          <span className="eyebrow">Live lab</span>
          <h2 className="section-title" id="header-lab-title">
            Turn a header off.
            <br />
            Watch the path open.
          </h2>
          <p className="section-lede">
            The five response headers are enforced by default. Flip one off and its risk drops onto the
            open-paths rail, threaded to the key that should have stopped it.
          </p>
        </div>

        <div className="hwl" data-reveal>
          <div className="hwl-bar">
            <div className="hwl-presets" role="group" aria-label="Header presets">
              <span className="hwl-bar-label">Preset</span>
              <div className="hwl-seg">
                {Object.entries(PRESETS).map(([name, preset]) => {
                  const active = (name === "locked" && lockedAll) || (name === "bare" && bareAll);
                  return (
                    <button
                      key={name}
                      type="button"
                      className={`hwl-seg-btn${active ? " is-active" : ""}`}
                      aria-pressed={active}
                      onClick={() => setWall(presetWall(name))}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <dl className="hwl-hud">
              <div className="hwl-stat">
                <dt>Paths open</dt>
                <dd className="hwl-stat-num">
                  {counts.open}
                  <span className="hwl-stat-of"> / {HEADER_DEFS.length}</span>
                </dd>
              </div>
              <div className="hwl-stat">
                <dt>Blocked</dt>
                <dd className="hwl-stat-num">
                  {counts.blocked}
                  <span className="hwl-stat-of"> / {HEADER_DEFS.length}</span>
                </dd>
              </div>
              <div className="hwl-stat hwl-stat-wide">
                <dt>Last blocked</dt>
                <dd className={`hwl-stat-word${blockedName && wall.on[blockedName.id] ? "" : " is-none"}`}>{blockedName && wall.on[blockedName.id] ? blockedName.risk : "—"}</dd>
              </div>
            </dl>
          </div>

          <div className="hwl-stage" ref={panelRef}>
            <div className="hwl-canvas" aria-hidden="true">
              <canvas ref={canvasRef} />
            </div>
            <div className="hwl-rail">
              <p className="hwl-rail-label">Open paths</p>
              {openDefs.length === 0 ? (
                <p className="hwl-rail-empty">No open paths. All five headers are enforced.</p>
              ) : (
                <ul className="hwl-rail-list">
                  {openDefs.map((d) => (
                    <li key={d.id} className="hwl-rail-row">
                      <span className="hwl-rail-risk">{d.risk}</span>
                      <span className="hwl-rail-note">{d.riskNote}</span>
                      <span className="hwl-rail-src">{d.name}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <p className="hwl-figcap">
              <span className="hwl-figcap-dot" aria-hidden="true" />
              Working model of the five header checks in every standard scan.
            </p>
          </div>

          <p className="hwl-status" role="status" aria-live="polite">
            {status}
          </p>

          <div className="hwl-cards">
            {HEADER_DEFS.map((d) => {
              const isOn = Boolean(wall.on[d.id]);
              return (
                <button
                  key={d.id}
                  type="button"
                  role="switch"
                  aria-checked={isOn}
                  className={`hwl-card${isOn ? "" : " is-off"}${hover === d.id ? " is-hover" : ""}`}
                  onClick={() => setWall((w) => toggleWall(w, d.id))}
                  onMouseEnter={() => onCardHover(d.id)}
                  onMouseLeave={() => onCardLeave(d.id)}
                  onFocus={() => onCardHover(d.id)}
                  onBlur={() => onCardLeave(d.id)}
                >
                  <span className="hwl-card-head">
                    <span className="hwl-card-name">{d.name}</span>
                    <span className="hwl-switch" aria-hidden="true">
                      <span className="hwl-knob" />
                    </span>
                  </span>
                  <span className="hwl-card-state">{isOn ? "On" : "Off"}</span>
                  <span className="hwl-card-value"><span className="hwl-card-value-label">Set</span>{d.value}</span>
                  <span className="hwl-card-what">{d.what}</span>
                  <span className="hwl-card-risk">
                    <span className={`hwl-tag${isOn ? " is-safe" : " is-open"}`}>{isOn ? "Blocks" : "Opens"}</span>
                    {d.risk} · {d.riskNote}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
