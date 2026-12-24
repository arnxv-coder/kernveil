/* Copies the app's scanner engine into the publishable package so the
   website and npm users always run the same curated checks.
   Usage: npm run sync:scanner  (or: node scripts/sync-scanner-pkg.mjs) */
import { readFileSync, writeFileSync } from "node:fs";

const source = new URL("../api/_lib/scanCore.js", import.meta.url);
const target = new URL("../packages/kernscan/src/engine.js", import.meta.url);

const banner = `/* Generated from api/_lib/scanCore.js - do not edit directly.
   Run \`npm run sync:scanner\` at the repo root to refresh. */

`;

writeFileSync(target, banner + readFileSync(source, "utf8"));
console.log("synced api/_lib/scanCore.js -> packages/kernscan/src/engine.js");
