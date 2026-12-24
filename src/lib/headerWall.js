// The five response headers kernscan's scanner checks on every standard scan.
// Each one is modelled as a key on the "response headers" strip and, when it is
// missing, as a risk tile on the "open paths" rail next to it.
export const HEADER_DEFS = [
  {
    id: "csp",
    key: "CSP",
    name: "Content-Security-Policy",
    value: "script-src 'self'",
    risk: "XSS",
    riskNote: "injected script",
    stops: "Third-party script injection",
    what: "Tells the browser which sources scripts and frames may load from, so a tag injected into your page can't pull code from an attacker's domain.",
  },
  {
    id: "xfo",
    key: "X-FRAME",
    name: "X-Frame-Options",
    value: "DENY",
    risk: "FRAMED",
    riskNote: "clickjacking",
    stops: "Clickjacking overlays",
    what: "Stops other sites embedding your pages in a frame. Without it, a hidden overlay can sit on top of your buttons and collect the clicks.",
  },
  {
    id: "nosniff",
    key: "NOSNIFF",
    name: "X-Content-Type-Options",
    value: "nosniff",
    risk: "MIME",
    riskNote: "guessed type",
    stops: "MIME-type guessing",
    what: "Stops the browser second-guessing a file's declared type, so an uploaded text file can't be run as a script or a page.",
  },
  {
    id: "referrer",
    key: "REFERRER",
    name: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
    risk: "LEAK",
    riskNote: "full url",
    stops: "Full URL leaks",
    what: "Sends only the bare origin to other sites, so private paths and query strings in the address stay on your side of the link.",
  },
  {
    id: "hsts",
    key: "HSTS",
    name: "Strict-Transport-Security",
    value: "max-age=31536000",
    risk: "HTTP",
    riskNote: "downgrade",
    stops: "HTTPS downgrade",
    what: "After one HTTPS visit the browser refuses plain HTTP to your host for a year, closing the window for a downgrade attack.",
  },
];

export const PRESETS = {
  locked: {
    label: "Locked down",
    note: "All five headers enforced — every key sits pressed and the risk rail is clear.",
    on: { csp: true, xfo: true, nosniff: true, referrer: true, hsts: true },
    lastBlocked: "hsts",
  },
  bare: {
    label: "Bare server",
    note: "No headers configured — all five paths open at once.",
    on: { csp: false, xfo: false, nosniff: false, referrer: false, hsts: false },
    lastBlocked: null,
  },
};

/** Default is "all five on, nothing open". */
export function presetWall(name) {
  const preset = PRESETS[name] || PRESETS.locked;
  return { on: { ...preset.on }, lastBlocked: preset.lastBlocked };
}

/**
 * Toggle one header. Switching to "on" records it as the most recently blocked
 * risk (so an evicted tile slides off the rail); switching to "off" opens its
 * path again and clears the blocked marker if it was this header.
 */
export function toggleWall(wall, id) {
  const turningOn = !wall.on[id];
  return {
    on: { ...wall.on, [id]: turningOn },
    lastBlocked: turningOn ? id : wall.lastBlocked === id ? null : wall.lastBlocked,
  };
}

export function wallStatus(wall) {
  const open = HEADER_DEFS.filter((d) => !wall.on[d.id]);
  if (open.length === 0) return "All five response headers are enforced. Nothing is open.";
  if (open.length === 5) return "No response headers are enforced. All five paths are open.";
  return `${open.length} ${open.length === 1 ? "path is" : "paths are"} open: ${open.map((d) => d.risk).join(", ")}.`;
}

export function wallCounts(wall) {
  const open = HEADER_DEFS.filter((d) => !wall.on[d.id]);
  return { open: open.length, blocked: HEADER_DEFS.length - open.length, openIds: open.map((d) => d.id) };
}
