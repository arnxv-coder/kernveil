/* ============================================================
   kernscan - campaign attribution

   The bio link points at /?ref=ig. The ref is remembered for the
   session so it survives the hop to /scan and travels with the scan
   request, where it is reported alongside the lead.
   ============================================================ */

const KEY = "kernscan.ref";

/** Keep only a short, safe token so a query string cannot smuggle junk in. */
export function cleanRef(value) {
  const ref = String(value || "").trim().toLowerCase();
  return /^[a-z0-9_-]{1,32}$/.test(ref) ? ref : "";
}

/** Remember ?ref= from the current URL. Call once at startup. */
export function captureRef() {
  try {
    const ref = cleanRef(new URLSearchParams(window.location.search).get("ref"));
    if (ref) window.sessionStorage.setItem(KEY, ref);
  } catch {
    // Storage can be unavailable (private mode). Attribution is best-effort.
  }
}

/** The remembered ref, or "" when this visit had none. */
export function getRef() {
  try {
    return cleanRef(window.sessionStorage.getItem(KEY));
  } catch {
    return "";
  }
}
