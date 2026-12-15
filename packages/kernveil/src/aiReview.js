/* ============================================================
   Kernveil - optional AI review for the deep codebase scan

   The deterministic checks decide what is suspicious; the AI only
   reads those findings and explains them. It is off unless all three
   environment variables are set (any OpenAI-compatible endpoint):

     KERNVEIL_AI_URL    e.g. https://api.openai.com/v1
     KERNVEIL_AI_KEY    your provider key - never printed
     KERNVEIL_AI_MODEL  e.g. the model you have access to

   Nothing is sent when the scan found nothing, and the code itself is
   never uploaded - only the finding lines (file:line, message, masked
   evidence).
   ============================================================ */

export function aiConfigured(env = process.env) {
  return Boolean(env.KERNVEIL_AI_URL && env.KERNVEIL_AI_KEY && env.KERNVEIL_AI_MODEL);
}

/**
 * Asks the configured model to triage the findings of a deep scan.
 * Never throws: returns { configured, text?, error? }.
 *
 * @param {object} report a codeScan result
 * @param {{ env?: object, fetchImpl?: typeof fetch }} [options]
 */
export async function aiReview(report, options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (!aiConfigured(env)) {
    return { configured: false, error: "Set KERNVEIL_AI_URL, KERNVEIL_AI_KEY and KERNVEIL_AI_MODEL to enable the AI review." };
  }
  const lines = [];
  for (const check of report.checks || []) {
    for (const f of check.findings || []) {
      lines.push(`${f.file}:${f.line} [${check.title}] ${f.message} :: ${f.evidence}`);
    }
  }
  if (!lines.length) return { configured: true, text: "Nothing to review - the deterministic scan found no findings." };

  const prompt =
    "You are a careful security reviewer. A static scan of a codebase produced the findings below. " +
    "For each one, say in one short line whether it looks like a true positive and the single most useful fix. " +
    "Do not invent findings. End with a one-line priority.\n\n" +
    lines.slice(0, 40).join("\n");

  try {
    const res = await fetchImpl(env.KERNVEIL_AI_URL.replace(/\/+$/, "") + "/chat/completions", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + env.KERNVEIL_AI_KEY,
      },
      body: JSON.stringify({
        model: env.KERNVEIL_AI_MODEL,
        messages: [{ role: "user", content: prompt }],
        max_tokens: 700,
      }),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) return { configured: true, error: "AI provider returned " + res.status };
    const data = await res.json();
    const text = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || "";
    return { configured: true, text: text.trim() || "The provider returned an empty answer." };
  } catch (err) {
    return { configured: true, error: "AI review failed: " + (err && err.message ? err.message : err) };
  }
}
