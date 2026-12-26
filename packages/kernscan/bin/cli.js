#!/usr/bin/env node
/* kernscan - curated security checks for the terminal.

   Website scan:  kernscan <domain> [--premium|--deep] [--json] [--ci]
   Codebase scan: kernscan scan <dir> [standard|premium|deep] [--ai] [--json] [--ci]
*/
import fs from "node:fs";
import { scan, codeScan, aiReview } from "../src/index.js";
import { collectFindings } from "../src/aiReview.js";
import { login, logout, whoami, consumeCodebaseQuota, configPath } from "../src/auth.js";

const HELP = `kernscan - curated website and codebase security checks

Usage:
  kernscan <domain> [--premium|--deep] [--json] [--ci]
  kernscan scan <directory> [standard|premium|deep] [--ai] [--json] [--ci]
  kernscan login [email] [password]
  kernscan logout
  kernscan whoami

Codebase scans need a free kernscan account (run "kernscan login" or
"kernscan login <email> <password>") and use one advanced scan from your
plan's weekly allowance (free 2, Essential 7, Premium 25, Elite 50).

Codebase tiers:
  standard   secrets, environment files, credential configs, gitignore gaps
  premium    + dangerous code patterns, dependency audit, git-tracked secrets
  deep       + git history, infrastructure and Cloudflare Workers config

Options:
  --premium  add CORS, cookie, CSP-quality and extended-path checks to a website scan
  --deep     add scoped subdomain, redirect-chain and HTTP-method checks to Premium
  --ai       deep only: review findings with the configured AI provider (advisory)
             (OpenAI-compatible vars or Cloudflare Workers AI credentials)
  --json     print the raw result as JSON
  --ci       exit with code 1 when any check fails
  --help     show this help
`;

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const positional = args.filter((a) => !a.startsWith("--"));

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

async function websiteScan(host, { depth, json, ci }) {
  const result = await scan(host, { depth });
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (!result.dnsOk) {
    console.log(`${result.host}: no public DNS records were found, so there is nothing to scan.`);
  } else {
    console.log(`kernscan - ${result.host} (${result.depth})`);
    console.log("");
    for (const check of result.checks) {
      const tag = check.status.toUpperCase().padEnd(5);
      console.log(`[${tag}] ${check.title}`);
      if (check.summary) console.log(`        ${check.summary}`);
      if (check.fix && check.status !== "pass") console.log(`        fix: ${check.fix}`);
    }
    const { fail, warn, pass, unknown } = result.totals;
    console.log("");
    console.log(`Score ${result.score}/100 (${result.grade}) - ${fail} fail, ${warn} warn, ${pass} pass, ${unknown} unknown`);
  }
  if (ci && result.checks.some((c) => c.status === "fail")) process.exitCode = 1;
}

function printAiReview(review, report) {
  console.log("");
  console.log("AI review (advisory)");
  if (!review.configured || review.error) {
    console.log(review.error || "AI review is unavailable.");
    return;
  }
  if (review.note) console.log(review.note);

  const sources = new Map(collectFindings(report).map((finding) => [finding.ref, finding]));
  for (const [index, batch] of review.batches.entries()) {
    if (review.batches.length > 1) console.log(`Batch ${index + 1}/${review.batches.length}`);
    if (batch.summary.headline) console.log(batch.summary.headline);
    for (const priority of batch.summary.priorities) console.log(`  Priority: ${priority}`);
    for (const item of batch.reviews) {
      const source = sources.get(item.ref);
      const location = source ? `${source.file}:${source.line}` : item.ref;
      console.log(`  [${item.validation_status} / ${item.assessed_severity}] ${location}`);
      if (item.explanation) console.log(`    ${item.explanation}`);
      if (item.remediation.summary) console.log(`    Fix: ${item.remediation.summary}`);
    }
    for (const limitation of batch.summary.limitations) console.log(`  Limitation: ${limitation}`);
  }
  if (review.coverage) {
    console.log(`Coverage: ${review.coverage.findings_reviewed}/${review.coverage.findings_received} findings reviewed; complete security coverage is not claimed.`);
  }
  for (const skipped of review.skipped || []) console.log(`  Not reviewed (${skipped.refs.length} finding(s)): ${skipped.reason}`);
}

async function codebaseScan(dir, tier, { json, ci, ai }) {
  const depth = tier === "deep" ? "deep" : tier === "premium" ? "premium" : "standard";
  let quota;
  try {
    quota = await consumeCodebaseQuota();
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
    return;
  }
  const result = codeScan(dir, { depth });

  const aiResult = ai && depth === "deep" ? await aiReview(result) : null;

  if (json) {
    console.log(JSON.stringify(aiResult ? { ...result, aiReview: aiResult } : result, null, 2));
  } else {
    console.log(`kernscan - ${result.target} (codebase, ${result.depth}, ${result.filesScanned} files)`);
    console.log("");
    for (const check of result.checks) {
      const tag = (check.status === "pass" ? "PASS" : check.status === "unknown" ? "UNKN" : "WARN").padEnd(5);
      console.log(`[${tag}] ${check.title}`);
      if (check.summary) console.log(`        ${check.summary}`);
      for (const f of check.findings) {
        console.log(`        ${f.file}:${f.line} ${f.message} (${f.evidence})`);
      }
    }
    const { high, medium, low } = result.totals;
    console.log("");
    console.log(`Score ${result.score}/100 (${result.grade}) - ${high} high, ${medium} medium, ${low} low`);
    console.log(`Advanced scans: ${quota.used}/${quota.limit} this week (${quota.plan})`);
  }

  if (aiResult && !json) printAiReview(aiResult, result);

  if (ci && (result.totals.high > 0 || !result.coverage.complete)) process.exitCode = 1;
}

async function prompt(question) {
  const rl = (await import("node:readline/promises")).createInterface({ input: process.stdin, output: process.stdout });
  try { return await rl.question(question); } finally { rl.close(); }
}

const [first, second, third] = positional;

async function handleLogin(args) {
  let email = args[0];
  let password = args[1];
  if (!email) email = (await prompt("Email: ")).trim();
  if (!password) password = await prompt("Password: ");
  const user = await login(email, password);
  console.log(`Signed in as ${user.email}${user.name ? " (" + user.name + ")" : ""}.`);
  console.log(`Config: ${configPath()}`);
}

async function handleLogout() {
  await logout();
  console.log("Signed out.");
}

async function handleWhoami() {
  const result = await whoami();
  console.log(`Signed in as ${result.me.user.email} (${result.me.user.name || "no name"})`);
  console.log(`Plan: ${result.quota ? result.quota.user.plan : "unknown"}`);
  if (result.quota) console.log(`Advanced scans: ${result.quota.used}/${result.quota.limit} this week`);
}

async function main() {
  if (flags.has("--help") || !first) {
    console.log(HELP);
    process.exitCode = first ? 0 : 1;
  } else if (first === "login") {
    await handleLogin(positional.slice(1));
  } else if (first === "logout") {
    await handleLogout();
  } else if (first === "whoami") {
    await handleWhoami();
  } else if (first === "scan") {
    if (!second) {
      console.log(HELP);
      process.exitCode = 1;
    } else if (isDir(second)) {
      await codebaseScan(second, third || "standard", { json: flags.has("--json"), ci: flags.has("--ci"), ai: flags.has("--ai") });
    } else {
      const depth = third === "deep" || flags.has("--deep") ? "deep" : third === "premium" || flags.has("--premium") ? "premium" : "standard";
      await websiteScan(second, { depth, json: flags.has("--json"), ci: flags.has("--ci") });
    }
  } else if (isDir(first)) {
    await codebaseScan(first, second || "standard", { json: flags.has("--json"), ci: flags.has("--ci"), ai: flags.has("--ai") });
  } else {
    const depth = flags.has("--deep") ? "deep" : flags.has("--premium") ? "premium" : "standard";
    await websiteScan(first, { depth, json: flags.has("--json"), ci: flags.has("--ci") });
  }
}

main().catch((err) => {
  console.error(err && err.message ? err.message : String(err));
  process.exitCode = 1;
});
