/* ============================================================
   kernscan - circuit breaker for outbound providers

   Per provider (in-memory per instance): after `failures` consecutive
   failures the breaker opens for `cooldownMs`; one trial request is
   allowed through after the cooldown (half-open). While open, callers
   get the fallback immediately instead of waiting on a dead provider.

   A provider that is merely unhealthy should not take the whole request
   down, so `withBreaker` accepts a fallback factory that receives the
   reason and returns the same shape a normal result would have.
   ============================================================ */

const DEFAULTS = { failures: 5, cooldownMs: 30_000 };
const states = new Map(); // name -> { failures, openedAt, halfOpen }

function stateFor(name) {
  let s = states.get(name);
  if (!s) {
    s = { failures: 0, openedAt: 0, halfOpen: false };
    states.set(name, s);
  }
  return s;
}

/** True while the breaker is open (callers can short-circuit). */
export function breakerOpen(name, now = Date.now()) {
  const s = states.get(name);
  if (!s || !s.openedAt) return false;
  return now - s.openedAt < (s.cooldownMs || DEFAULTS.cooldownMs);
}

/**
 * Run fn() through the breaker. On error (or if fn reports failure by
 * throwing) the failure is counted and the error rethrown, so the
 * caller keeps its existing error handling. When the breaker is open
 * the fallback is returned instead of calling fn.
 */
export async function withBreaker(name, fn, fallback, opts = {}) {
  const cfg = { ...DEFAULTS, ...opts };
  const s = stateFor(name);
  s.cooldownMs = cfg.cooldownMs;
  const now = Date.now();
  if (s.openedAt) {
    if (now - s.openedAt < cfg.cooldownMs) {
      return fallback("circuit open");
    }
    if (s.halfOpen) return fallback("circuit half-open");
    s.halfOpen = true;
  }
  try {
    const out = await fn();
    s.failures = 0;
    s.openedAt = 0;
    s.halfOpen = false;
    return out;
  } catch (err) {
    s.halfOpen = false;
    s.failures += 1;
    if (s.failures >= cfg.failures) {
      s.openedAt = Date.now();
      s.failures = 0;
    }
    throw err;
  }
}

/** Record a failure without throwing (for providers that return status codes). */
export function noteFailure(name, opts = {}) {
  const cfg = { ...DEFAULTS, ...opts };
  const s = stateFor(name);
  s.cooldownMs = cfg.cooldownMs;
  s.failures += 1;
  if (s.failures >= cfg.failures) {
    s.openedAt = Date.now();
    s.failures = 0;
  }
}

/** Record a success (resets consecutive failures). */
export function noteSuccess(name) {
  const s = states.get(name);
  if (!s) return;
  s.failures = 0;
  s.openedAt = 0;
  s.halfOpen = false;
}

/** Test helper. */
export function resetBreakers() {
  states.clear();
}
