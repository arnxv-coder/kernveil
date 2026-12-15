#!/usr/bin/env node
/* kernveil - curated security checks for the terminal.

   Website scan:  kernveil <domain> [--deep] [--json] [--ci]
   Codebase scan: kernveil scan <dir> [standard|premium|deep] [--ai] [--json] [--ci]
*/
import fs from "node:fs";
import { scan, codeScan, aiReview } from "../src/index.js";

const HELP = `kernveil - curated website and codebase security checks

Usage:
  kernveil <domain> [--deep] [--json] [--ci]
  kernveil scan <directory> [standard|premium|deep] [--ai] [--json] [--ci]

Codebase tiers:
  standard   secrets, environment files, credential configs, gitignore gaps
  premium    + dangerous code patterns, dependency audit, git-tracked secrets
  deep       + leaked secrets in git history, infrastructure files

Options:
  --deep     add subdomain, redirect-chain and HTTP-method checks to a website scan
  --ai       deep only: triage findings with the configured AI provider
             (KERNVEIL_AI_URL, KERNVEIL_AI_KEY, KERNVEIL_AI_MODEL)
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
    console.log(`kernveil - ${result.host} (${result.depth})`);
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

async function codebaseScan(dir, tier, { json, ci, ai }) {
  const depth = tier === "deep" ? "deep" : tier === "premium" ? "premium" : "standard";
  const result = codeScan(dir, { depth });

  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`kernveil - ${result.target} (codebase, ${result.depth}, ${result.filesScanned} files)`);
    console.log("");
    for (const check of result.checks) {
      const tag = (check.status === "pass" ? "PASS" : check.status === "unknown" ? "UNKN" : "WARN").padEnd(5);
      console.log(`[${tag}] ${check.title}`);
      for (const f of check.findings) {
        console.log(`        ${f.file}:${f.line} ${f.message} (${f.evidence})`);
      }
    }
    const { high, medium, low } = result.totals;
    console.log("");
    console.log(`Score ${result.score}/100 (${result.grade}) - ${high} high, ${medium} medium, ${low} low`);
  }

  if (ai && depth === "deep") {
    const review = await aiReview(result);
    console.log("");
    console.log("AI review");
    console.log(review.configured ? review.text || review.error : review.error);
  }

  if (ci && result.totals.high > 0) process.exitCode = 1;
}

const [first, second, third] = positional;

if (flags.has("--help") || !first) {
  console.log(HELP);
  process.exitCode = first ? 0 : 1;
} else if (first === "scan") {
  if (!second) {
    console.log(HELP);
    process.exitCode = 1;
  } else if (isDir(second)) {
    await codebaseScan(second, third || "standard", { json: flags.has("--json"), ci: flags.has("--ci"), ai: flags.has("--ai") });
  } else {
    const depth = third === "deep" || flags.has("--deep") ? "deep" : "standard";
    await websiteScan(second, { depth, json: flags.has("--json"), ci: flags.has("--ci") });
  }
} else if (isDir(first)) {
  await codebaseScan(first, second || "standard", { json: flags.has("--json"), ci: flags.has("--ci"), ai: flags.has("--ai") });
} else {
  const depth = flags.has("--deep") ? "deep" : "standard";
  await websiteScan(first, { depth, json: flags.has("--json"), ci: flags.has("--ci") });
}
