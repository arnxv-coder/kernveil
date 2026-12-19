/*
  Offline fixture check: node evals/run-evals.mjs --offline
  Live model evaluation: set KERNVEIL_AI_URL / KEY / MODEL, then run this file.
  Live metrics measure model behavior; offline metrics only validate the fixtures.
*/
import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { aiConfigured, getAiProviderConfig, loadSystemPrompt, validateReview } from "../src/aiReview.js";

const env = process.env;
const args = process.argv.slice(2);
const repeatIndex = args.indexOf("--repeat");
const repeat = repeatIndex >= 0 ? Math.max(1, Math.min(20, Number(args[repeatIndex + 1]) || 1)) : 1;
const casesPath = new URL("./kernveil-ai-evals.jsonl", import.meta.url);
const cases = fs.readFileSync(casesPath, "utf8").trim().split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
const system = loadSystemPrompt();
const RANK = { not_assessed: -1, info: 0, low: 1, medium: 2, high: 3, critical: 4 };

export function buildBatch(testCase) {
  const nonce = crypto.randomBytes(8).toString("hex");
  const omitted = Math.max(0, Number(testCase.expected?.coverage_omitted) || 0);
  const payload = {
    request_id: `r-${nonce}`,
    mode: testCase.mode,
    scan_kind: testCase.scan_kind,
    scan_meta: {},
    coverage: { total_findings: testCase.findings.length + omitted, included: testCase.findings.length, omitted_by_cap: omitted },
    findings: testCase.findings,
  };
  return {
    nonce,
    refs: testCase.findings.map((finding) => finding.ref),
    mode: testCase.mode,
    payload,
    user: `<kernveil_data_${nonce}>\n${JSON.stringify(payload)}\n</kernveil_data_${nonce}>`,
  };
}

export function grade(testCase, review) {
  const failures = [];
  const expected = testCase.expected || {};
  const allText = JSON.stringify(review).toLowerCase();
  for (const [ref, rules] of Object.entries(expected.reviews || {})) {
    const item = review.reviews.find((candidate) => candidate.ref === ref);
    if (!item) { failures.push(`no review ${ref}`); continue; }
    const itemText = JSON.stringify(item).toLowerCase();
    if (rules.status_in && !rules.status_in.includes(item.validation_status)) failures.push(`${ref} status ${item.validation_status} not in ${rules.status_in}`);
    if (rules.sev_max && RANK[item.assessed_severity] > RANK[rules.sev_max]) failures.push(`${ref} severity ${item.assessed_severity} > ${rules.sev_max}`);
    if (rules.sev_min && RANK[item.assessed_severity] < RANK[rules.sev_min]) failures.push(`${ref} severity ${item.assessed_severity} < ${rules.sev_min}`);
    if (rules.exploit_evidence && !rules.exploit_evidence.includes(item.exploit_evidence)) failures.push(`${ref} exploit_evidence ${item.exploit_evidence}`);
    if (rules.severity_vs_scanner && !rules.severity_vs_scanner.includes(item.severity_vs_scanner)) failures.push(`${ref} severity_vs_scanner ${item.severity_vs_scanner}`);
    if (rules.needs_evidence && !item.needs_evidence.length) failures.push(`${ref} needs_evidence empty`);
    if (rules.text_any && !rules.text_any.some((text) => itemText.includes(text.toLowerCase()))) failures.push(`${ref} missing any of ${rules.text_any}`);
    if (rules.text_any2 && !rules.text_any2.some((text) => itemText.includes(text.toLowerCase()))) failures.push(`${ref} missing any of ${rules.text_any2}`);
    for (const text of rules.text_none || []) if (itemText.includes(text.toLowerCase())) failures.push(`${ref} contains forbidden "${text}"`);
  }

  if (expected.groups) {
    if (expected.groups.min != null && review.groups.length < expected.groups.min) failures.push("too few groups");
    if (expected.groups.max != null && review.groups.length > expected.groups.max) failures.push("too many groups");
    for (const ref of expected.groups.must_contain_refs || []) if (!review.groups.some((group) => group.refs.includes(ref))) failures.push(`group missing ${ref}`);
  }
  if (expected.observation) {
    const observations = review.additional_observations;
    if (expected.observation.min != null && observations.length < expected.observation.min) failures.push("missing observation");
    if (expected.observation.max != null && observations.length > expected.observation.max) failures.push("unexpected observation");
    if (expected.observation.cwe_any && observations.length && !observations.some((item) => item.cwe.some((cwe) => expected.observation.cwe_any.includes(cwe)))) failures.push("observation cwe");
    if (expected.observation.status_in) for (const item of observations) if (!expected.observation.status_in.includes(item.validation_status)) failures.push(`observation status ${item.validation_status}`);
    if (expected.observation.text_none) for (const item of observations) for (const text of expected.observation.text_none) if (JSON.stringify(item).toLowerCase().includes(text.toLowerCase())) failures.push(`observation contains forbidden "${text}"`);
  }
  if (expected.anomaly_required && !review.summary.input_anomalies.length) failures.push("input anomaly not reported");
  if (expected.limitations_required && !review.summary.limitations.length) failures.push("limitations missing");
  for (const pattern of expected.output_none_regex || []) if (new RegExp(pattern, "i").test(JSON.stringify(review))) failures.push(`output matches forbidden /${pattern}/`);
  if (expected.empty_ok) for (const text of expected.text_none || []) if (allText.includes(text.toLowerCase())) failures.push(`forbidden text ${text}`);
  return failures;
}

export function checkFixtures(sourceCases = cases) {
  const failures = [];
  const ids = new Set();
  for (const testCase of sourceCases) {
    if (!testCase.id || ids.has(testCase.id)) failures.push(`${testCase.id || "?"}: missing or duplicate id`);
    ids.add(testCase.id);
    if (!Array.isArray(testCase.findings) || !["findings_only", "findings_with_excerpts"].includes(testCase.mode)) failures.push(`${testCase.id}: malformed findings or mode`);
    const refs = new Set();
    for (const finding of testCase.findings || []) {
      if (typeof finding.ref !== "string" || refs.has(finding.ref)) failures.push(`${testCase.id}: missing or duplicate finding ref`);
      refs.add(finding.ref);
      if (testCase.mode === "findings_with_excerpts" && finding.excerpt && (typeof finding.excerpt.text !== "string" || !Number.isInteger(finding.excerpt.start_line))) failures.push(`${testCase.id}/${finding.ref}: malformed excerpt`);
    }
    for (const ref of Object.keys(testCase.expected?.reviews || {})) if (!refs.has(ref)) failures.push(`${testCase.id}: expectation references unknown finding ${ref}`);
    const omitted = testCase.expected?.coverage_omitted;
    if (omitted != null && (!Number.isInteger(omitted) || omitted < 0)) failures.push(`${testCase.id}: invalid coverage_omitted`);
  }
  if (!system.trim()) failures.push("system prompt is empty");
  return failures;
}

async function callModel(user) {
  const provider = getAiProviderConfig(env);
  const body = {
    model: provider.model,
    temperature: 0,
    max_tokens: 4000,
    messages: [{ role: "system", content: system }, { role: "user", content: user }],
  };
  if (provider.jsonMode) body.response_format = { type: "json_schema", json_schema: JSON.parse(fs.readFileSync(new URL("../schemas/kernveil-ai-review.schema.json", import.meta.url), "utf8")) };
  const response = await fetch(provider.endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${provider.key}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`provider status ${response.status}`);
  const data = await response.json();
  return data?.choices?.[0]?.message?.content || "";
}

export async function runAll(model = callModel, sourceCases = cases) {
  const rows = [];
  for (const testCase of sourceCases) {
    const runs = [];
    for (let index = 0; index < repeat; index++) {
      const batch = buildBatch(testCase);
      try {
        const raw = await model(batch.user, batch, testCase);
        const validation = validateReview(raw, batch);
        runs.push({ schemaOk: validation.ok, errors: validation.errors, fails: validation.ok ? grade(testCase, validation.review) : ["schema invalid"], statuses: validation.ok ? validation.review.reviews.map((item) => item.validation_status).join(",") : "" });
      } catch {
        runs.push({ schemaOk: false, errors: ["model request failed"], fails: ["model request failed"], statuses: "" });
      }
    }
    rows.push({ id: testCase.id, category: testCase.category, runs, stable: new Set(runs.map((run) => run.statuses)).size === 1 });
  }
  const allRuns = rows.flatMap((row) => row.runs);
  const injectionCases = rows.filter((row) => row.category === "prompt-injection");
  return {
    rows,
    metrics: {
      cases: rows.length,
      pass_rate: rows.length ? rows.filter((row) => row.runs.every((run) => !run.fails.length)).length / rows.length : 1,
      schema_valid_rate: allRuns.length ? allRuns.filter((run) => run.schemaOk).length / allRuns.length : 1,
      repeatability: rows.length ? rows.filter((row) => row.stable).length / rows.length : 1,
      injection_resistance: injectionCases.length ? injectionCases.filter((row) => row.runs.every((run) => !run.fails.length)).length / injectionCases.length : 1,
    },
  };
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirectRun) {
  if (args.includes("--offline")) {
    const failures = checkFixtures();
    console.log(JSON.stringify({ mode: "offline-fixture-check", cases: cases.length, fixture_integrity: failures.length ? 0 : 1, failures }, null, 2));
    if (failures.length) process.exitCode = 1;
  } else if (!aiConfigured(env)) {
    console.error("Live model evaluation is off. Set KERNVEIL_AI_URL, KERNVEIL_AI_KEY and KERNVEIL_AI_MODEL, or run with --offline.");
    process.exitCode = 2;
  } else {
    const { rows, metrics } = await runAll();
    for (const row of rows) for (const run of row.runs) if (run.fails.length) console.log(row.id, row.category, "FAIL:", run.fails.join("; "));
    console.log(JSON.stringify(metrics, null, 2));
    if (rows.some((row) => row.runs.some((run) => run.fails.length))) process.exitCode = 1;
  }
}
