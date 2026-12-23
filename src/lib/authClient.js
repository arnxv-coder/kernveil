// Small client helpers for the account endpoints in api/auth.js.

/**
 * POST an auth action. On failure the thrown Error carries `field` (when the
 * server named the input that caused it) and `code` (e.g. EMAIL_TAKEN,
 * NO_DATABASE) so forms can point at the right control.
 */
export async function authPost(action, body) {
  const res = await fetch(`/api/auth?action=${action}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || "Something went wrong. Please try again.");
    err.field = data.field || "";
    err.code = data.code || "";
    throw err;
  }
  return data;
}

/** The signed-in user, or null (also null when the server is unreachable). */
export async function fetchMe() {
  try {
    const res = await fetch("/api/auth?action=me");
    if (!res.ok) return null;
    const data = await res.json().catch(() => ({}));
    return data.user || null;
  } catch {
    return null;
  }
}
