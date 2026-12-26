// Small client helpers for the account endpoints in api/auth.js and api/quota.js.
// Identical in-flight requests share one fetch, so a double click or two
// components asking for the same account state at once never doubles the work.

const inFlight = new Map();

function track(key, promise) {
  inFlight.set(key, promise);
  const clear = () => {
    if (inFlight.get(key) === promise) inFlight.delete(key);
  };
  // Settle on both paths; attaching .finally() here would create a second
  // rejected promise with no handler when the request fails.
  promise.then(clear, clear);
  return promise;
}

/** GET JSON with in-flight de-duplication. Resolves to { res, data }. */
export function getJson(url) {
  if (inFlight.has(url)) return inFlight.get(url);
  const promise = fetch(url, { headers: { accept: "application/json" } }).then(async (res) => {
    const data = await res.json().catch(() => ({}));
    return { res, data };
  });
  return track(url, promise);
}

/**
 * POST an auth action. On failure the thrown Error carries `field` (when the
 * server named the input that caused it) and `code` (e.g. EMAIL_TAKEN,
 * NO_DATABASE) so forms can point at the right control.
 */
export async function authPost(action, body) {
  const payload = JSON.stringify(body || {});
  const key = `POST:${action}:${payload}`;
  if (inFlight.has(key)) return inFlight.get(key);
  const promise = (async () => {
    const res = await fetch(`/api/auth?action=${action}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: payload,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || "Something went wrong. Please try again.");
      err.field = data.field || "";
      err.code = data.code || "";
      throw err;
    }
    return data;
  })();
  return track(key, promise);
}

/**
 * Detailed account state for pages that need to tell "signed out" apart from
 * "server unreachable":
 *   { status: "ok", user, error: "" } | { status: "anonymous", user: null } |
 *   { status: "error", user: null, error }
 */
export async function fetchMeState() {
  try {
    const { res, data } = await getJson("/api/auth?action=me");
    if (res.status === 401) return { status: "anonymous", user: null, error: "" };
    if (!res.ok) {
      return { status: "error", user: null, error: data.error || "Could not load your account." };
    }
    if (!data.user) {
      return { status: "error", user: null, error: "The server returned an unexpected account response." };
    }
    return { status: "ok", user: data.user, error: "" };
  } catch {
    return { status: "error", user: null, error: "Could not reach the server. Check your connection and try again." };
  }
}

/** The signed-in user, or null (also null when the server is unreachable). */
export async function fetchMe() {
  const state = await fetchMeState();
  return state.status === "ok" ? state.user : null;
}

/** This week's advanced-scan allowance for the signed-in account. */
export async function fetchQuotaStatus() {
  try {
    const { res, data } = await getJson("/api/quota?action=status");
    if (res.status === 401) return { ok: false, unauthenticated: true, error: "" };
    if (!res.ok) {
      return { ok: false, unauthenticated: false, error: data.error || "Could not load scan usage." };
    }
    const limit = Number(data.limit);
    const used = Number(data.used);
    if (!Number.isFinite(limit) || !Number.isFinite(used) || limit <= 0 || used < 0) {
      return { ok: false, unauthenticated: false, error: "Usage response was incomplete." };
    }
    return {
      ok: true,
      unauthenticated: false,
      error: "",
      plan: data.plan || (data.user && data.user.plan) || "free",
      limit,
      used: Math.min(used, limit),
      rawUsed: used,
    };
  } catch {
    return { ok: false, unauthenticated: false, error: "Could not reach the server." };
  }
}
