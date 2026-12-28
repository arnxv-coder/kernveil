/* ============================================================
   kernscan - small named micro-interaction primitives
   Each one is a tiny, dependency-free DOM pattern styled at the
   end of styles/marketing.css (section 23). Motion turns off
   under prefers-reduced-motion through the shared media query.
   ============================================================ */

/**
 * Letter roll: the visible copy rolls up letter by letter to reveal a
 * duplicate on hover/focus. Screen readers get one clean label.
 */
export function RollText({ text }) {
  const chars = Array.from(text);
  return (
    <span className="roll">
      <span className="sr-only">{text}</span>
      <span className="roll-track" aria-hidden="true">
        {chars.map((ch, i) => (
          <span className="roll-ch" key={i} style={{ "--i": i }}>
            <span className="roll-a">{ch === " " ? "\u00A0" : ch}</span>
            <span className="roll-b">{ch === " " ? "\u00A0" : ch}</span>
          </span>
        ))}
      </span>
    </span>
  );
}

/**
 * Arrow relay: the arrow leaves to the right while a second one enters
 * from the left, so the hover state never shows an empty gap.
 */
export function RelayArrow() {
  const arrow = (
    <svg className="ic ic-arrow" viewBox="0 0 24 24" fill="none">
      <path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
  return (
    <span className="relay" aria-hidden="true">
      <span className="relay-a">{arrow}</span>
      <span className="relay-b">{arrow}</span>
    </span>
  );
}

/** Check mark for the "Sent" state of the morphing button. */
export function CheckIcon() {
  return (
    <svg className="ic ic-check" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path className="ic-check-path" d="M5 12.5l4.2 4.2L19 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Tracing outline: an SVG rect whose stroke draws itself around a card on
 * hover/focus (pathLength=100 lets CSS animate stroke-dashoffset cleanly).
 */
export function TraceFrame() {
  return (
    <svg className="trace-frame" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <rect x="0" y="0" width="100" height="100" pathLength="100" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
