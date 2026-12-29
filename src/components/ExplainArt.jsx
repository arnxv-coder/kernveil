/* Hand-drawn SVG motion graphics for the "explain like I'm 5" story. */

export function HouseArt() {
  return (
    <svg viewBox="0 0 320 220" className="ex-svg" aria-hidden="true">
      <circle className="ex-sun" cx="268" cy="42" r="18" />
      <path className="ex-roof" d="M58 130 L160 54 L262 130" />
      <rect className="ex-wall" x="84" y="130" width="152" height="74" rx="2" />
      <rect className="ex-door" x="146" y="152" width="30" height="52" rx="2" />
      <circle className="ex-knob" cx="169" cy="178" r="3" />
      <rect className="ex-window ex-w1" x="102" y="148" width="26" height="24" rx="2" />
      <rect className="ex-window ex-w2" x="194" y="148" width="26" height="24" rx="2" />
      <path className="ex-ground" d="M40 204 H280" />
    </svg>
  );
}

export function ScanArt() {
  return (
    <svg viewBox="0 0 320 220" className="ex-svg" aria-hidden="true">
      <path className="ex-roof" d="M58 130 L160 54 L262 130" />
      <rect className="ex-wall" x="84" y="130" width="152" height="74" rx="2" />
      <rect className="ex-door" x="146" y="152" width="30" height="52" rx="2" />
      <rect className="ex-window ex-w1" x="102" y="148" width="26" height="24" rx="2" />
      <rect className="ex-window ex-w2" x="194" y="148" width="26" height="24" rx="2" />
      <g className="ex-beam">
        <path d="M160 112 L92 170 L228 170 Z" />
      </g>
      <g className="ex-chip ex-chip-1"><rect x="22" y="36" width="86" height="26" rx="13" /><text x="65" y="53">door locked</text></g>
      <g className="ex-chip ex-chip-2"><rect x="204" y="36" width="94" height="26" rx="13" /><text x="251" y="53">windows shut</text></g>
      <g className="ex-chip ex-chip-3"><rect x="112" y="184" width="96" height="26" rx="13" /><text x="160" y="201">mailbox safe</text></g>
    </svg>
  );
}

export function KeyArt() {
  return (
    <svg viewBox="0 0 320 220" className="ex-svg" aria-hidden="true">
      <rect className="ex-mat" x="92" y="150" width="136" height="22" rx="4" />
      <g className="ex-key">
        <circle cx="126" cy="128" r="14" />
        <path d="M140 128 H196 M180 128 V142 M194 128 V138" />
      </g>
      <g className="ex-ring">
        <circle cx="126" cy="140" r="34" />
      </g>
      <text className="ex-bang" x="232" y="96">!</text>
      <g className="ex-chip ex-chip-key"><rect x="196" y="168" width="104" height="26" rx="13" /><text x="248" y="185">key under mat</text></g>
    </svg>
  );
}

export function ShieldArt() {
  return (
    <svg viewBox="0 0 320 220" className="ex-svg" aria-hidden="true">
      <g className="ex-shield">
        <path d="M160 28 L246 62 V122 C246 166 206 192 160 202 C114 192 74 166 74 122 V62 Z" />
        <path className="ex-check" d="M122 118 L150 146 L202 92" />
      </g>
      <g className="ex-stars">
        <circle cx="48" cy="58" r="4" /><circle cx="278" cy="74" r="3" /><circle cx="262" cy="176" r="4" /><circle cx="58" cy="160" r="3" />
      </g>
    </svg>
  );
}
