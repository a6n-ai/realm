// Replays an export into a fresh local D1 and checks parity against the source totals:
//   pnpm exec tsx --tsconfig tsconfig.d1.json db/d1/etl/load-local.mts <exportDir>
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { getPlatformProxy } from "wrangler";
import type { TableDef } from "@foundry/database/factory";
import * as schema from "../schema/index";
import { buildPlan, compareTotals, d1Totals, type Manifest, type Source } from "./core";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: load-local.mts <exportDir>");
  process.exit(2);
}
type D1 = { prepare(q: string): { run(): Promise<unknown>; all<T>(): Promise<{ results: T[] }> }; batch(s: unknown[]): Promise<unknown>; exec(q: string): Promise<unknown> };
const proxy = await getPlatformProxy<{ DB: D1 }>({ configPath: fileURLToPath(new URL("../spike/wrangler.jsonc", import.meta.url)), persist: false });
const d1 = proxy.env.DB;
const baseline = await generateSQLiteMigration(await generateSQLiteDrizzleJson({}), await generateSQLiteDrizzleJson(schema));
await d1.batch(baseline.map((s: string) => d1.prepare(s)));

const files = readdirSync(dir).filter((f) => /^\d{3}-.*\.sql$/.test(f)).sort();
let statements = 0;
const failures: string[] = [];
for (const f of files) {
  const text = readFileSync(join(dir, f), "utf8");
  const list = text.split(/;\n(?=INSERT INTO ")/).map((s) => s.trim()).filter(Boolean).map((s) => (s.endsWith(";") ? s : `${s};`));
  for (const st of list) {
    try {
      await d1.prepare(st).run();
      statements += 1;
    } catch (e) {
      failures.push(`${f}: ${(e as Error).message.slice(0, 160)}`);
      if (failures.length > 20) break;
    }
  }
}
console.log(`${files.length} files, ${statements} statements, ${failures.length} failures`);
for (const f of failures.slice(0, 10)) console.log(f);

const fk = await d1.prepare("PRAGMA foreign_key_check").all<{ table: string; parent: string }>();
console.log("foreign key violations:", fk.results.length, fk.results.slice(0, 5).map((r) => `${r.table}->${r.parent}`).join(" "));

const defs = schema.tableDefs as Record<string, TableDef>;
const byName = new Map(Object.values(defs).map((d) => [d.name, d]));
const sameColumns: Source = {
  columns: async (t) => (byName.has(t) ? [{ name: "id", type: "text" }, ...Object.values(byName.get(t)!.columns).map((c) => ({ name: c.spec.name, type: "text" }))] : null),
  ids: async () => [],
  rows: () => (async function* () {})(),
  aggregates: async () => ({ count: 0, sums: {} }),
};
const plan = await buildPlan(sameColumns, defs);
const source = JSON.parse(readFileSync(join(dir, "source-totals.json"), "utf8")) as Manifest;
const got = await d1Totals(async (q) => (await d1.prepare(q).all<Record<string, number>>()).results, { ...plan, tables: plan.tables.filter((t) => t.name in source) });
const diffs = compareTotals(source, got);
console.log(`parity: ${Object.keys(source).length} tables compared, ${diffs.length} differences`);
for (const d of diffs.slice(0, 15)) console.log(` ${d.table} ${d.what}: source ${d.source}, d1 ${d.d1}`);
await proxy.dispose();
process.exit(failures.length || diffs.length ? 1 : 0);
