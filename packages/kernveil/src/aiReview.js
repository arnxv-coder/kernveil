/* Optional AI review sidecar for deterministic Kernveil scan findings.
   The model cannot change scanner results, scores, or severities. */
import crypto from "node:crypto";
import fs from "node:fs";

export const MAX_FINDINGS_PER_CALL = 15;
export const MAX_CALLS = 3;
export const DEFAULT_CLOUDFLARE_MODEL = "@cf/openai/gpt-oss-20b";
const MAX_RESPONSE_CHARS = 100_000;
const SEVERITY = ["critical", "high", "medium", "low", "info", "not_assessed"];
const EXCERPT_REQUIRED_RULES = new Set(["code-patterns", "entropy-sweep", "generic-credentials"]);
const SENSITIVE_RULES = new Set(["generic-credentials", "entropy-sweep", "secrets-in-files", "git-history"]);
const SEVERITY_RANK = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

const SCHEMA = JSON.parse(fs.readFileSync(new URL("../schemas/kernveil-ai-review.schema.json", import.meta.url), "utf8"));
const SYSTEM_PROMPT = [
  fs.readFileSync(new URL("../prompts/kernveil-ai-system-prompt.md", import.meta.url), "utf8").trim(),
  "Required output JSON Schema:",
  JSON.stringify(SCHEMA, null, 2),
].join("\n\n");
const CLOUDFLARE_JSON_MODELS = new Set([
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  "@cf/meta/llama-3-8b-instruct",
  "@cf/meta/llama-3.1-8b-instruct",
  "@hf/nousresearch/hermes-2-pro-mistral-7b",
  "@hf/thebloke/deepseek-coder-6.7b-instruct-awq",
  "@cf/deepseek-ai/deepseek-r1-distill-qwen-32b",
]);

const SECRET_PATTERNS = [
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/gi,
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/gi,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{22,}\b/g,
  /\bAIza[0-9A-Za-z\-_]{35}\b/g,
  /\bsk_live_[0-9A-Za-z]{24,}\b/g,
  /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g,
  /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b/g,
  /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/-]{16,}={0,2}\b/gi,
  /((?:api[_-]?key|secret|token|password|passwd|private[_-]?key|client[_-]?secret|authorization)\s*[:=]\s*["']?)[^\s"'`,;]{8,}/gi,
  /([?&](?:access_token|api_key|token|client_secret|password)=)[^&#\s]+/gi,
];

const cleanText = (value, maxLength = 300) => String(value ?? "")
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ")
  .slice(0, maxLength);

const cleanExcerpt = (value) => redact(value)
  .replace(/\r\n?/g, "\n")
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ")
  .slice(0, 1500);

/** Remove recognized credential material from any text sent to or returned from a model. */
export function redact(text) {
  let result = String(text ?? "");
  for (const pattern of SECRET_PATTERNS) result = result.replace(pattern, (_match, prefix) => `${prefix || ""}[redacted]`);
  return result
    .replace(/https?:\/\/\S+/g, "[link removed]")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "");
}

const promptText = (value, maxLength) => cleanText(redact(value), maxLength);

export function refFor(finding) {
  const raw = [finding?.rule, finding?.file, finding?.line, finding?.message].map((value) => String(value ?? "")).join("|");
  return `f-${crypto.createHash("sha256").update(raw).digest("hex").slice(0, 10)}`;
}

function getExcerpts(excerpts, ref) {
  if (excerpts instanceof Map) return excerpts.get(ref);
  if (excerpts && typeof excerpts === "object") return excerpts[ref];
  return undefined;
}

/** Flatten and rank scanner findings without changing the underlying report. */
export function collectFindings(report = {}) {
  const findings = [];
  for (const check of Array.isArray(report.checks) ? report.checks : []) {
    for (const finding of Array.isArray(check?.findings) ? check.findings : []) {
      const normalized = { ...finding, rule: finding?.rule || check?.id || "unknown" };
      findings.push(normalized);
    }
  }

  const refCounts = new Map();
  return findings
    .map((finding, order) => {
      const baseRef = refFor(finding);
      const occurrence = (refCounts.get(baseRef) || 0) + 1;
      refCounts.set(baseRef, occurrence);
      return { ...finding, ref: occurrence === 1 ? baseRef : `${baseRef}-${occurrence}`, order };
    })
    .sort((a, b) => (SEVERITY_RANK[a.severity] ?? 5) - (SEVERITY_RANK[b.severity] ?? 5) || a.order - b.order)
    .map(({ order: _order, ...finding }) => finding);
}

function sanitizeFinding(finding, excerpts) {
  const output = {
    ref: finding.ref,
    rule: promptText(finding.rule || "unknown", 100),
    scanner_severity: SEVERITY.includes(finding.severity) ? finding.severity : null,
    file: promptText(finding.file, 200),
    line: Number.isInteger(finding.line) && finding.line > 0 ? finding.line : null,
    message: promptText(finding.message, 200),
    scanner_evidence: SENSITIVE_RULES.has(finding.rule) ? "[masked value]" : promptText(finding.evidence, 200),
  };
  if (typeof finding.status === "string") output.scanner_status = promptText(finding.status, 40);

  const excerpt = getExcerpts(excerpts, finding.ref);
  if (excerpt && typeof excerpt === "object" && Number.isInteger(excerpt.start_line) && excerpt.start_line > 0 && typeof excerpt.text === "string") {
    output.excerpt = {
      start_line: excerpt.start_line,
      text: cleanExcerpt(excerpt.text),
    };
  }
  return output;
}

/** Create provider-ready calls. Source excerpts are included only when explicitly supplied. */
export function buildBatches(report, { excerpts = null, maxPerCall = MAX_FINDINGS_PER_CALL, maxCalls = MAX_CALLS } = {}) {
  const findings = collectFindings(report);
  const perCall = Math.max(1, Math.min(MAX_FINDINGS_PER_CALL, Number.isInteger(maxPerCall) ? maxPerCall : MAX_FINDINGS_PER_CALL));
  const callLimit = Math.max(1, Math.min(MAX_CALLS, Number.isInteger(maxCalls) ? maxCalls : MAX_CALLS));
  const batches = [];

  for (let offset = 0; offset < findings.length && batches.length < callLimit; offset += perCall) {
    const slice = findings.slice(offset, offset + perCall);
    const nonce = crypto.randomBytes(8).toString("hex");
    const safeFindings = slice.map((finding) => sanitizeFinding(finding, excerpts));
    const mode = safeFindings.some((finding) => finding.excerpt) ? "findings_with_excerpts" : "findings_only";
    const payload = {
      request_id: `r-${nonce}`,
      mode,
      scan_kind: "codebase",
      scan_meta: {
        depth: promptText(report?.depth, 20),
        files_scanned: Number.isInteger(report?.filesScanned) ? report.filesScanned : 0,
        ignored_files: Number.isInteger(report?.ignoredFiles) ? report.ignoredFiles : 0,
      },
      coverage: {
        total_findings: findings.length,
        included: safeFindings.length,
        omitted_by_cap: Math.max(0, findings.length - perCall * callLimit),
      },
      findings: safeFindings,
    };
    batches.push({
      nonce,
      refs: safeFindings.map((finding) => finding.ref),
      mode,
      payload,
      user: `<kernveil_data_${nonce}>\n${JSON.stringify(payload)}\n</kernveil_data_${nonce}>`,
    });
  }
  return batches;
}

function typeMatches(value, type) {
  if (type === "null") return value === null;
  if (type === "array") return Array.isArray(value);
  if (type === "object") return value !== null && typeof value === "object" && !Array.isArray(value);
  if (type === "integer") return Number.isInteger(value);
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  return typeof value === type;
}

function validateSchemaNode(value, node, location, errors) {
  if (Object.hasOwn(node, "const") && value !== node.const) errors.push(`${location}: expected constant`);
  if (node.enum && !node.enum.includes(value)) errors.push(`${location}: value is outside the allowed set`);

  const allowedTypes = Array.isArray(node.type) ? node.type : node.type ? [node.type] : [];
  if (allowedTypes.length && !allowedTypes.some((type) => typeMatches(value, type))) {
    errors.push(`${location}: wrong type`);
    return;
  }

  if (typeof value === "string") {
    if (Number.isInteger(node.maxLength) && [...value].length > node.maxLength) errors.push(`${location}: too long`);
    if (node.pattern && !new RegExp(node.pattern).test(value)) errors.push(`${location}: invalid format`);
  }
  if (typeof value === "number" && Number.isFinite(node.minimum) && value < node.minimum) errors.push(`${location}: below minimum`);

  if (Array.isArray(value)) {
    if (Number.isInteger(node.minItems) && value.length < node.minItems) errors.push(`${location}: too few items`);
    if (Number.isInteger(node.maxItems) && value.length > node.maxItems) errors.push(`${location}: too many items`);
    if (node.items) value.forEach((item, index) => validateSchemaNode(item, node.items, `${location}[${index}]`, errors));
  }

  if (value !== null && typeof value === "object" && !Array.isArray(value) && node.properties) {
    for (const key of node.required || []) if (!Object.hasOwn(value, key)) errors.push(`${location}.${key}: required`);
    for (const [key, item] of Object.entries(value)) {
      if (!Object.hasOwn(node.properties, key)) {
        if (node.additionalProperties === false) errors.push(`${location}.${key}: unexpected property`);
      } else {
        validateSchemaNode(item, node.properties[key], `${location}.${key}`, errors);
      }
    }
  }
}

function parseModelJson(raw) {
  if (typeof raw !== "string") raw = JSON.stringify(raw);
  if (typeof raw !== "string" || raw.length > MAX_RESPONSE_CHARS) throw new Error("response is empty or too large");
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return JSON.parse(fenced ? fenced[1] : trimmed);
}

function semanticErrors(review, batch) {
  const errors = [];
  const expectedRefs = new Set(batch.refs);
  const seenRefs = new Set();
  const payloadFindings = new Map((batch.payload.findings || []).map((finding) => [finding.ref, finding]));

  for (const item of review.reviews) {
    if (!expectedRefs.has(item.ref)) {
      errors.push(`reviews: unexpected ref ${item.ref}`);
      continue;
    }
    if (seenRefs.has(item.ref)) errors.push(`reviews: duplicate ref ${item.ref}`);
    seenRefs.add(item.ref);
    const finding = payloadFindings.get(item.ref);
    if (EXCERPT_REQUIRED_RULES.has(finding?.rule) && !finding?.excerpt && ["confirmed", "likely", "false_positive"].includes(item.validation_status)) {
      errors.push(`reviews.${item.ref}: this finding needs a code excerpt for that status`);
    }
    if (item.validation_status === "false_positive" && !finding?.excerpt) errors.push(`reviews.${item.ref}: false positive needs an excerpt`);
    if (item.exploit_evidence === "runtime_observed" && batch.payload.scan_kind !== "website") {
      errors.push(`reviews.${item.ref}: runtime observation is unsupported for a codebase scan`);
    }
    if (item.remediation.code_example && !finding?.excerpt) errors.push(`reviews.${item.ref}: code example needs an excerpt`);
    for (const ref of item.related_refs) if (!expectedRefs.has(ref)) errors.push(`reviews.${item.ref}: unknown related ref`);
  }
  for (const ref of expectedRefs) if (!seenRefs.has(ref)) errors.push(`reviews: missing ref ${ref}`);

  const groupIds = new Set();
  for (const group of review.groups) {
    if (groupIds.has(group.group_id)) errors.push(`groups: duplicate group_id ${group.group_id}`);
    groupIds.add(group.group_id);
    if (new Set(group.refs).size !== group.refs.length || group.refs.some((ref) => !expectedRefs.has(ref))) errors.push(`groups.${group.group_id}: refs must be distinct findings in this batch`);
  }

  if (batch.mode === "findings_only" && review.additional_observations.length) errors.push("additional_observations: excerpts are required");
  for (const observation of review.additional_observations) {
    const matchingExcerpt = (batch.payload.findings || []).find((finding) => finding.excerpt?.text?.includes(observation.quote) && finding.file === observation.file);
    if (!observation.quote || !matchingExcerpt) {
      errors.push("additional_observations: quote must appear verbatim in an excerpt from the same file");
      continue;
    }
    const excerpt = matchingExcerpt.excerpt;
    const offset = excerpt.text.indexOf(observation.quote);
    const quoteStart = excerpt.start_line + excerpt.text.slice(0, offset).split("\n").length - 1;
    const quoteLineCount = observation.quote.split("\n").length;
    if (observation.line < quoteStart || observation.line >= quoteStart + quoteLineCount) errors.push("additional_observations: line must point into the quoted excerpt");
  }

  if (batch.payload.coverage?.omitted_by_cap > 0 && review.summary.limitations.length === 0) {
    errors.push("summary.limitations: must disclose findings omitted by the review cap");
  }
  if (review.coverage.findings_received !== batch.refs.length) errors.push("coverage.findings_received: must equal findings in this model call");
  if (review.coverage.findings_reviewed !== batch.refs.length) errors.push("coverage.findings_reviewed: every supplied finding must be reviewed");
  if (review.coverage.not_reviewed_refs.length) errors.push("coverage.not_reviewed_refs: this call requires one review for every supplied finding");
  return errors;
}

/** Validate against Claude's JSON Schema and enforce cross-field trust boundaries. Never throws. */
export function validateReview(raw, batch) {
  let review;
  try {
    review = parseModelJson(raw);
  } catch {
    return { ok: false, errors: ["response is not valid bounded JSON"], review: null };
  }
  const errors = [];
  validateSchemaNode(review, SCHEMA, "$", errors);
  if (errors.length) return { ok: false, errors: errors.slice(0, 40), review: null };

  if (!batch?.payload || !Array.isArray(batch.refs)) return { ok: false, errors: ["invalid review batch"], review: null };
  if (review.request_id !== batch.payload.request_id) errors.push("request_id mismatch");
  if (review.mode !== batch.mode) errors.push("mode mismatch");
  errors.push(...semanticErrors(review, batch));
  if (errors.length) return { ok: false, errors: errors.slice(0, 40), review: null };

  const scrub = (value) => typeof value === "string"
    ? redact(value)
    : Array.isArray(value)
      ? value.map(scrub)
      : value && typeof value === "object"
        ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, scrub(item)]))
        : value;
  return { ok: true, errors: [], review: scrub(review) };
}

export function loadSystemPrompt() {
  return SYSTEM_PROMPT;
}

export function aiConfigured(env = process.env) {
  if (String(env.KERNVEIL_AI_PROVIDER || "").toLowerCase() === "cloudflare") {
    return /^[a-f0-9]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID || "").trim())
      && typeof env.CLOUDFLARE_API_TOKEN === "string" && env.CLOUDFLARE_API_TOKEN.trim().length > 0;
  }
  return [env.KERNVEIL_AI_URL, env.KERNVEIL_AI_KEY, env.KERNVEIL_AI_MODEL].every((value) => typeof value === "string" && value.trim().length > 0);
}

export function getAiProviderConfig(env = process.env) {
  if (!aiConfigured(env)) return null;
  if (String(env.KERNVEIL_AI_PROVIDER || "").toLowerCase() === "cloudflare") {
    const model = String(env.KERNVEIL_AI_MODEL || DEFAULT_CLOUDFLARE_MODEL).trim();
    return {
      endpoint: `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID.trim()}/ai/v1/chat/completions`,
      key: env.CLOUDFLARE_API_TOKEN.trim(),
      model,
      jsonMode: CLOUDFLARE_JSON_MODELS.has(model),
    };
  }
  return {
    endpoint: endpointFor(env.KERNVEIL_AI_URL.trim()),
    key: env.KERNVEIL_AI_KEY.trim(),
    model: env.KERNVEIL_AI_MODEL.trim(),
    jsonMode: false,
  };
}

function endpointFor(baseUrl) {
  return `${baseUrl.trim().replace(/\/+$/, "").replace(/\/chat\/completions$/i, "")}/chat/completions`;
}

/**
 * Reviews the deterministic codeScan output as an optional, advisory sidecar.
 * Excerpts are never read from disk; callers must explicitly pass them in `options.excerpts`.
 */
export async function aiReview(report, options = {}) {
  const env = options.env || process.env;
  if (!aiConfigured(env)) return { configured: false, error: "AI review is off. Configure a provider and its credentials to enable it." };
  const provider = getAiProviderConfig(env);

  const findings = collectFindings(report);
  const batches = buildBatches(report, options);
  if (!batches.length) {
    return {
      configured: true,
      batches: [],
      skipped: [],
      coverage: { findings_received: 0, findings_reviewed: 0, not_reviewed_refs: [], claims_complete_security_coverage: false },
      note: "The deterministic scan found no findings to review; this does not establish that the project is secure.",
    };
  }

  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const systemPrompt = typeof options.systemPrompt === "string" ? options.systemPrompt : SYSTEM_PROMPT;
  const result = { configured: true, batches: [], skipped: [] };
  for (const batch of batches) {
    let accepted = null;
    let lastReason = "provider returned an invalid review";
    for (let attempt = 0; attempt < 2 && !accepted; attempt++) {
      try {
        const userContent = attempt === 0 || !lastReason.startsWith("schema:")
          ? batch.user
          : `${batch.user}\n\nYour prior response failed local validation (${lastReason.slice(7)}). Return corrected JSON only.`;
        const requestBody = {
          model: provider.model,
          temperature: 0,
          max_tokens: 4000,
          messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userContent }],
        };
        if (provider.jsonMode) requestBody.response_format = { type: "json_schema", json_schema: SCHEMA };
        const response = await fetchImpl(provider.endpoint, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${provider.key}` },
          body: JSON.stringify(requestBody),
          signal: AbortSignal.timeout(60_000),
        });
        if (!response.ok) {
          lastReason = `provider status ${response.status}`;
          if (response.status < 500 && response.status !== 429) break;
          continue;
        }
        const data = await response.json();
        const content = data?.choices?.[0]?.message?.content;
        const validation = validateReview(content, batch);
        if (validation.ok) accepted = validation.review;
        else lastReason = `schema: ${validation.errors.slice(0, 5).join(", ")}`;
      } catch {
        lastReason = "provider request failed or timed out";
      }
    }
    if (accepted) result.batches.push(accepted);
    else result.skipped.push({ refs: batch.refs, reason: lastReason.replace(/^schema: .*/, "provider response failed local validation") });
  }

  const reviewed = new Set(result.batches.flatMap((batch) => batch.reviews.map((review) => review.ref)));
  const selected = new Set(batches.flatMap((batch) => batch.refs));
  const notReviewed = findings.map((finding) => finding.ref).filter((ref) => !reviewed.has(ref));
  const omittedByCap = findings.map((finding) => finding.ref).filter((ref) => !selected.has(ref));
  result.coverage = {
    findings_received: findings.length,
    findings_reviewed: reviewed.size,
    not_reviewed_refs: notReviewed,
    claims_complete_security_coverage: false,
    omitted_by_cap: omittedByCap.length,
    omitted_by_cap_refs: omittedByCap,
  };
  return result;
}

export const aiReviewV2 = aiReview;
