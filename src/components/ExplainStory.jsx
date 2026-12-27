import { useEffect, useState } from "react";
import { HouseArt, ScanArt, KeyArt, ShieldArt } from "./ExplainArt.jsx";

const ART = [HouseArt, ScanArt, KeyArt, ShieldArt];
const SCENE_MS = 4600;

/* Scenes for the "explain like I'm 5" story. Small SVG art is animated in CSS. */
const SCENES = [
  {
    id: "house",
    label: "Your website is a little house.",
    caption: "Anyone on the internet can walk up and knock on the door.",
  },
  {
    id: "scan",
    label: "kernscan walks around and checks.",
    caption: "Is the door locked? Are the windows shut? Is there a key under the mat?",
  },
  {
    id: "key",
    label: "Sometimes it finds a key under the mat.",
    caption: "That is a missing lock. A stranger could pick up the key and walk right in.",
  },
  {
    id: "safe",
    label: "Then it tells you exactly what to fix.",
    caption: "Lock the door. Shut the windows. Hide the key. Now only nice people visit.",
  },
];

export default function ExplainStory() {
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(true);
  const last = SCENES.length - 1;

  useEffect(() => {
    if (!playing || step === last) return undefined;
    const t = window.setTimeout(() => setStep((s) => Math.min(s + 1, last)), SCENE_MS);
    return () => window.clearTimeout(t);
  }, [step, playing, last]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "ArrowRight") setStep((s) => Math.min(s + 1, last));
      if (e.key === "ArrowLeft") setStep((s) => Math.max(s - 1, 0));
      if (e.key === " ") {
        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [last]);

  const go = (n) => {
    setStep(Math.max(0, Math.min(n, last)));
  };

  const scene = SCENES[step];
  const Art = ART[step];
  const pad = (n) => String(n).padStart(2, "0");

  return (
    <div className="ex">
      <div className="ex-head">
        <span className="ex-kicker mono">
          <span className="ex-eli5">ELI5</span> kernscan, explained like you&apos;re five
        </span>
        <span className="ex-count mono" aria-live="polite">
          {pad(step + 1)} / {pad(SCENES.length)}
        </span>
      </div>

      <div className="ex-body">
        <div className="ex-stage" key={scene.id}>
          <Art />
        </div>
        <div className="ex-copy" key={`copy-${scene.id}`}>
          <h3 className="ex-title" id="explain-title">{scene.label}</h3>
          <p className="ex-caption">{scene.caption}</p>
        </div>
      </div>

      <div className="ex-progress" aria-hidden="true">
        <span
          key={scene.id}
          className={`ex-progress-bar${playing ? "" : " is-paused"}${step === last ? " is-done" : ""}`}
          style={{ animationDuration: `${SCENE_MS}ms` }}
        />
      </div>

      <div className="ex-controls">
        <button className="ex-nav" type="button" onClick={() => go(step - 1)} disabled={step === 0}>
          Back
        </button>
        <button className="ex-nav" type="button" onClick={() => setPlaying((p) => !p)} disabled={step === last && playing}>
          {playing ? "Pause" : "Play"}
        </button>
        <div className="ex-dots" role="tablist" aria-label="Story steps">
          {SCENES.map((s, i) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={i === step}
              aria-label={`Step ${i + 1}: ${s.label}`}
              className={`ex-dot${i === step ? " is-on" : ""}`}
              onClick={() => go(i)}
            />
          ))}
        </div>
        {step < last ? (
          <button className="ex-nav ex-next" type="button" onClick={() => go(step + 1)}>
            Next
          </button>
        ) : (
          <button className="ex-nav ex-next" type="button" onClick={() => { setStep(0); setPlaying(true); }}>
            Again
          </button>
        )}
      </div>
    </div>
  );
}
