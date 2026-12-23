// Creates the organisation and its first owner. Local D1 unless --remote is passed. Safe to run again.
import { parseArgs } from "node:util";
import { wrangler } from "./lib/run.ts";
import { seedSql } from "./lib/seed-sql.ts";

const { values } = parseArgs({
  options: { org: { type: "string" }, email: { type: "string" }, name: { type: "string" }, remote: { type: "boolean" } },
});
const { org, email, name } = values;
if (!org?.trim() || !name?.trim() || !email?.includes("@")) {
  console.error('usage: node scripts/seed.ts --org "Ribbons & Riwaaz" --email x@y.z --name "N" [--remote]');
  process.exit(1);
}

const sql = seedSql({ orgName: org, email, name, now: Date.now() });
wrangler(["d1", "execute", "riwaaz", values.remote ? "--remote" : "--local", "--command", sql.join(";\n")]);
