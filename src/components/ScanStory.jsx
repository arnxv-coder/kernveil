/*
 * ScanStory — the pinned scroll-driven storytelling section.
 * Reuses the runway/pin pattern from the existing scroll stages
 * (.rt-runway / .rt-pin). As the visitor scrolls, the stage advances
 * scan → identify → explain → next and the mock website (MockSite)
 * transitions to match. Reduced motion: the story stays on the final
 * stage.
 */
import { useEffect, useRef, useState } from "react";
import MockSite from "./MockSite.jsx";
import { reducedMotion } from "../lib/web.js";

const STAGES = [
  { id: "scan", label: "Scan" },
  { id: "identify", label: "Identify" },
  { id: "explain", label: "Explain" },
  { id: "next", label: "Next step" },
];

export default function ScanStory() {
  const ref = useRef(null);
  const [stage, setStage] = useState("next");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reducedMotion()) {
      setStage("next");
      return undefined;
    }
    const onScroll = () => {
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight || window.visualViewport?.height || 0;
      const total = r.height - vh;
      let p = total > 0 ? (vh - r.top) / total : 1;
      p = Math.max(0, Math.min(1, p));
      const idx = Math.min(STAGES.length - 1, Math.floor(p * STAGES.length));
      setStage(STAGES[idx].id);
    };
    const onResize = () => onScroll();
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  const idx = Math.max(0, STAGES.findIndex((s) => s.id === stage));
  return (
    <section className="scan-story" id="scan-story" aria-labelledby="scan-story-title">
      <div className="container">
        <span className="eyebrow">Scan story</span>
        <h2 className="section-title" id="scan-story-title">One example, four stages</h2>
        <p className="section-lede">
          The same mock website, from inspection to next step.
        </p>
      </div>
      <div className="ss-runway" ref={ref}>
        <div className="ss-pin">
          <div className="ss-stage" key={stage}>
            <span className="ss-kicker">Stage {idx + 1} · {STAGES[idx].label}</span>
            <div className="ss-stage-copy">
              <MockSite stage={stage} />
            </div>
            <p className="ss-caption">
              {stage === "scan" && "A scan is running against the example site."}
              {stage === "identify" && "The exposed file is flagged."}
              {stage === "explain" && "In plain English: the file is reachable without a login, so anyone on the internet can read it."}
              {stage === "next" && "Next step: remove config.json from the web root, then re-scan."}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
