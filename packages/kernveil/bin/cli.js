#!/usr/bin/env node
/* kernveil - the curated website security checks, from the terminal. */
import { scan } from "../src/index.js";

const HELP = `kernveil - curated website security checks

Usage:
  kernveil <domain> [--deep] [--json] [--ci]

Options:
  --deep     add subdomain, redirect-chain and HTTP-method checks
  --json     print the raw result as JSON
  --ci       exit with code 1 when any check fails
  --help     show this help
`;

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const host = args.find((a) => !a.startsWith("--"));

if (flags.has("--help") || !host) {
  console.log(HELP);
  process.exitCode = host ? 0 : 1;
} else {
  const depth = flags.has("--deep") ? "deep" : "standard";
  try {
    const result = await scan(host, { depth });

    if (flags.has("--json")) {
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
      console.log(
        `Score ${result.score}/100 (${result.grade}) - ${fail} fail, ${warn} warn, ${pass} pass, ${unknown} unknown`
      );
    }

    if (flags.has("--ci") && result.checks.some((c) => c.status === "fail")) {
      process.exitCode = 1;
    }
  } catch (err) {
    console.error(`kernveil: ${err && err.message ? err.message : err}`);
    process.exitCode = 1;
  }
}
