/* Sets the plan for a subscriber email.
   Usage: node scripts/set-plan.mjs you@example.com premium
   Requires DATABASE_URL (run `vercel env pull` locally first). */
import { hasDb } from "../api/_lib/db.js";
import { setPlan } from "../api/_lib/store.js";
import { PLANS, planFor } from "../api/_lib/plans.js";

const [email, planArg] = process.argv.slice(2);
if (!email || !planArg) {
  console.error(`Usage: node scripts/set-plan.mjs <email> <plan>`);
  console.error(`Plans: ${Object.keys(PLANS).join(", ")}`);
  process.exit(1);
}
if (!PLANS[planArg]) {
  console.error(`Unknown plan "${planArg}". Plans: ${Object.keys(PLANS).join(", ")}`);
  process.exit(1);
}
if (!hasDb()) {
  console.error("DATABASE_URL (or POSTGRES_URL) is not set. Run `vercel env pull` first.");
  process.exit(1);
}

const row = await setPlan(email.trim().toLowerCase(), planFor(planArg));
console.log(row ? `${row.email} is now on ${row.plan}` : "Could not update the subscriber.");
