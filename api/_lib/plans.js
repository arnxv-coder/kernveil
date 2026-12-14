/* ============================================================
   Kernveil - plans and the weekly deep-scan allowance.

   Deep scans are the expensive kind of scan (subdomains, redirect
   chain, HTTP methods, a longer file list), so they are metered per
   week instead of per hour. A plan is just a name attached to a
   subscriber email; billing is a separate concern that is not
   connected yet.
   ============================================================ */

export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export const PLANS = {
  free: { id: "free", name: "Free", priceInr: 0, deepPerWeek: 2 },
  essential: { id: "essential", name: "Essential", priceInr: 299, deepPerWeek: 7 },
  premium: { id: "premium", name: "Premium", priceInr: 399, deepPerWeek: 25 },
  elite: { id: "elite", name: "Elite", priceInr: 499, deepPerWeek: 50 },
};

/** Unknown or missing plan names fall back to free. */
export function planFor(id) {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(PLANS, id) ? id : "free";
}

/** Weekly deep scans for a plan id (falls back to the free allowance). */
export function deepLimitFor(id) {
  return PLANS[planFor(id)].deepPerWeek;
}
