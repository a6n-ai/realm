// Loads the owner's Indian Meal Plan Master System workbook into an empty kitchen catalogue.
// Local D1 unless --remote is passed (an owner runs that; agents never do). Refuses to run over a
// catalogue that already has data, because the app owns it after the first import.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import * as XLSX from "xlsx";
import { CATALOGUE_TABLES, kitchenSql, type Sheets } from "./lib/kitchen-sql.ts";
import { wrangler } from "./lib/run.ts";

const { values } = parseArgs({ options: { file: { type: "string" }, remote: { type: "boolean" } } });
if (!values.file) {
  console.error("usage: node scripts/import-kitchen.ts --file <workbook.xlsx> [--remote]");
  process.exit(1);
}
const where = values.remote ? "--remote" : "--local";

const book = XLSX.read(readFileSync(values.file), { cellDates: true });
const sheets: Sheets = Object.fromEntries(book.SheetNames.map((n) => [n, XLSX.utils.sheet_to_json(book.Sheets[n], { header: 1, raw: true, defval: null })]));

const query = <T>(sql: string) => (JSON.parse(wrangler(["d1", "execute", "gharka", where, "--json", "--command", sql], true)) as { results: T[] }[])[0]?.results[0];

const orgId = query<{ id: string }>("SELECT id FROM organizations WHERE slug = 'gharka'")?.id;
if (!orgId) {
  console.error("No gharka organisation yet: run scripts/seed.ts first.");
  process.exit(1);
}

const count = (table: string) => `(SELECT count(*) FROM ${table} WHERE organization_id = '${orgId}')`;
const used = query<{ n: number }>(`SELECT ${["dishes", "meal_sizes", "dish_categories"].map(count).join(" + ")} AS n`)?.n;
if (used !== 0) {
  console.error("The catalogue already has data, which an import would not overwrite. To load the workbook afresh, run these first:\n");
  for (const table of CATALOGUE_TABLES) console.error(`  DELETE FROM ${table} WHERE organization_id = '${orgId}';`);
  process.exit(1);
}

const { statements, counts } = kitchenSql(sheets, orgId, Date.now());
const file = join(mkdtempSync(join(tmpdir(), "gharka-kitchen-")), "import.sql");
writeFileSync(file, `${statements.join(";\n")};\n`);
wrangler(["d1", "execute", "gharka", where, "--file", file]);
// Lines whose dish or ingredient is unknown fall out of the join without an error.
const written = query<{ n: number }>(`SELECT ${count("recipe_lines")} AS n`)?.n;
if (written !== counts.recipeLines) {
  console.error(`The workbook has ${counts.recipeLines} recipe lines but ${written} were written: a line names an unknown dish or ingredient.`);
  process.exit(1);
}
console.log("Imported", counts);
