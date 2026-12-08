// Imports the owner's Indian Meal Plan Master System workbook into the kitchen tables.
// Local D1 unless --remote is passed (an owner runs that; agents never do). Safe to run again.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import * as XLSX from "xlsx";
import { kitchenSql, type Sheets } from "./lib/kitchen-sql.ts";
import { wrangler } from "./lib/run.ts";

const { values } = parseArgs({ options: { file: { type: "string" }, remote: { type: "boolean" } } });
if (!values.file) {
  console.error("usage: node scripts/import-kitchen.ts --file <workbook.xlsx> [--remote]");
  process.exit(1);
}
const where = values.remote ? "--remote" : "--local";

const book = XLSX.read(readFileSync(values.file), { cellDates: true });
const sheets: Sheets = Object.fromEntries(book.SheetNames.map((n) => [n, XLSX.utils.sheet_to_json(book.Sheets[n], { header: 1, raw: true, defval: null })]));

const orgOut = wrangler(["d1", "execute", "gharka", where, "--json", "--command", "SELECT id FROM organizations WHERE slug = 'gharka'"], true);
const orgId = (JSON.parse(orgOut) as { results: { id: string }[] }[])[0]?.results[0]?.id;
if (!orgId) {
  console.error("No gharka organisation yet: run scripts/seed.ts first.");
  process.exit(1);
}

const { statements, counts } = kitchenSql(sheets, orgId, Date.now());
const file = join(mkdtempSync(join(tmpdir(), "gharka-kitchen-")), "import.sql");
writeFileSync(file, `${statements.join(";\n")};\n`);
wrangler(["d1", "execute", "gharka", where, "--file", file]);
console.log("Imported", counts);
