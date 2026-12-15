// Export a Postgres snapshot as D1 INSERT files:
//   TIFFIN_SOURCE_URL=... pnpm exec tsx --tsconfig tsconfig.d1.json db/d1/etl/run.mts <outDir>
// Read only against Postgres. Writes NNN-<table>.sql, source-totals.json, report.json and parity.sql; touches no D1.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TableDef } from "@foundry/database/factory";
import { tableDefs } from "../schema/index";
import { exportAll, sourceTotals } from "./core";
import { openPgSource } from "./pg-source";

const url = process.env.TIFFIN_SOURCE_URL;
const out = process.argv[2];
if (!url || !out) {
  console.error("usage: TIFFIN_SOURCE_URL=<postgres url> tsx db/d1/etl/run.mts <outDir>");
  process.exit(2);
}
mkdirSync(out, { recursive: true });

const { source, close } = await openPgSource(url);
try {
  const files = new Map<string, string[]>();
  const defs = tableDefs as Record<string, TableDef>;
  const { plan, report, manifest } = await exportAll(source, defs, async (table, statements) => {
    files.set(table, [...(files.get(table) ?? []), ...statements]);
  });
  const totals = await sourceTotals(source, plan);
  writeFileSync(join(out, "report.json"), JSON.stringify({ rows: report.rows, orphans: report.orphans, jsonIds: report.jsonIds, problems: report.problems, missingTables: plan.missingTables, droppedColumns: plan.droppedColumns }, null, 2));
  writeFileSync(join(out, "source-totals.json"), JSON.stringify(totals, null, 2));
  writeFileSync(join(out, "exported-totals.json"), JSON.stringify(manifest, null, 2));
  if (report.problems.length || plan.missingTables.length) {
    console.error(`${report.problems.length} problems, ${plan.missingTables.length} missing tables: see report.json. No SQL written.`);
    process.exit(1);
  }
  let n = 0;
  for (const t of plan.tables) {
    const statements = files.get(t.name);
    if (statements) writeFileSync(join(out, `${String((n += 1)).padStart(3, "0")}-${t.name}.sql`), statements.join("\n") + "\n");
  }
  console.log(`${plan.tables.length} tables, ${Object.values(report.rows).reduce((a, b) => a + b, 0)} rows -> ${out}`);
} finally {
  await close();
}
