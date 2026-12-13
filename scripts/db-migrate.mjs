/* Applies db/schema.sql to the database in DATABASE_URL.
   Usage: npm run db:migrate  (or: node scripts/db-migrate.mjs) */
import { readFileSync } from "node:fs";
import { hasDb, query } from "../api/_lib/db.js";

if (!hasDb()) {
  console.error("DATABASE_URL (or POSTGRES_URL) is not set. Run `vercel env pull` first.");
  process.exit(1);
}

const sqlText = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
const statements = sqlText
  .split(";")
  .map((s) => s.trim())
  .filter((s) => s && !s.split("\n").every((line) => !line.trim() || line.trim().startsWith("--")));

for (const statement of statements) {
  await query(statement);
  const firstLine = statement.split("\n").find((line) => line.trim() && !line.trim().startsWith("--"));
  console.log(`ok: ${(firstLine || statement).trim().slice(0, 70)}`);
}
console.log(`Done - ${statements.length} statement(s) applied.`);
