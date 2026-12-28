/**
 * One-off: reads Postgres in a single read-only snapshot and writes a .sql file that loads it into an empty,
 * migrated D1. Old bigint ids are too large for JavaScript numbers, so each row's D1 id is its public id and
 * every reference is remapped. Writes nothing anywhere else.
 *
 *   DATABASE_URL=... pnpm exec tsx scripts/d1-copy/copy.ts <out.sql>
 *
 * The output holds customer data and password hashes: keep it outside the repo and delete it afterwards.
 */
import { writeFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/d1";
import { orderedTables, sourceDatabase, storedColumns, tableName } from "./shared";

type Row = Record<string, unknown>;

const out = process.argv[2];
if (!out) throw new Error("usage: copy.ts <out.sql>");

const pg = sourceDatabase();
const builder = drizzle({} as never);
const ID = /^\d{15,}$/;

const literal = (v: unknown) => {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "1" : "0";
  return `'${String(v).replaceAll("'", "''")}'`;
};

async function main() {
  const tables = orderedTables();
  const rows = new Map<string, Row[]>();
  const pgColumns = new Map<string, Set<string>>();

  await pg.begin("isolation level repeatable read read only", async (tx) => {
    const cols = await tx`select table_name, column_name from information_schema.columns where table_schema = 'public'`;
    for (const c of cols) {
      const set = pgColumns.get(c.table_name) ?? new Set<string>();
      pgColumns.set(c.table_name, set.add(c.column_name));
    }
    for (const name of pgColumns.keys()) rows.set(name, [...(await tx`select * from ${tx(name)}`)] as Row[]);
  });

  // Nothing is left behind silently: every Postgres table and column needs a D1 home.
  const names = new Set(tables.map(tableName));
  const lost: string[] = [...pgColumns.keys()].filter((t) => !names.has(t));
  for (const t of tables) {
    const kept = new Set(Object.values(storedColumns(t)).map(([, c]) => c.name));
    for (const c of pgColumns.get(tableName(t)) ?? []) if (!kept.has(c) && c !== "public_id") lost.push(`${tableName(t)}.${c}`);
  }
  if (lost.length) throw new Error(`No D1 home for: ${lost.join(", ")}`);

  // Ids are unique across tables (one generator), so one map covers every reference.
  const ids = new Map<string, string>();
  for (const list of rows.values()) {
    for (const r of list) if (typeof r.id === "string" && ID.test(r.id)) ids.set(r.id, String(r.public_id ?? r.id));
  }
  const appRow = rows.get("app")?.[0];
  if (!appRow) throw new Error("No app row in Postgres");
  const appId = ids.get(String(appRow.id)) ?? String(appRow.id);
  const unresolved = new Map<string, number>();

  const text = (table: string, column: string, value: string) => {
    if (ID.test(value)) {
      const mapped = ids.get(value);
      if (mapped) return mapped;
      // Production's current_app_id() is not an app row id; every row belongs to the one app.
      if (column === "app_id") return appId;
      const key = `${table}.${column}`;
      unresolved.set(key, (unresolved.get(key) ?? 0) + 1);
      return value;
    }
    // Ledger source ids can be "<id>:<suffix>".
    return value.replace(/^\d{15,}(?=:)/, (id) => ids.get(id) ?? id);
  };

  const statements = ["PRAGMA defer_foreign_keys = on;"];
  for (const table of tables) {
    const name = tableName(table);
    let list = rows.get(name) ?? [];
    // A brand must exist before its franchises.
    if (name === "organization") list = [...list].sort((a, b) => Number(a.parent_organization_id != null) - Number(b.parent_organization_id != null));
    for (const row of list) {
      const values: Row = {};
      for (const [key, column] of storedColumns(table)) {
        if (!pgColumns.get(name)!.has(column.name)) continue;
        const v = column.name === "id" && row.public_id != null && ID.test(String(row.id)) ? row.public_id : row[column.name];
        if (v === null || v === undefined) values[key] = null;
        else if (column.dataType === "date") values[key] = v instanceof Date ? v : new Date(Number(v));
        else if (column.dataType === "number") values[key] = v instanceof Date ? v.getTime() : Number(v);
        else if (column.dataType === "boolean") values[key] = Boolean(v);
        // Enum arrays arrive as "{a,b}".
        else if (column.dataType === "json") values[key] = typeof v === "string" && /^\{.*\}$/.test(v) ? v.slice(1, -1).split(",").filter(Boolean) : v;
        else values[key] = text(name, column.name, v instanceof Date ? v.toISOString() : String(v));
      }
      const { sql, params } = builder.insert(table).values(values as never).toSQL();
      let i = 0;
      const statement = `${sql.replace(/\?/g, () => literal(params[i++]))};`;
      if (statement.length > 100_000) throw new Error(`A ${name} row is over D1's 100 KB statement limit`);
      statements.push(statement);
    }
    console.log(`${name}: ${list.length}`);
  }

  writeFileSync(out!, `${statements.join("\n")}\n`, { mode: 0o600 });
  for (const [key, n] of unresolved) console.warn(`kept as is, no row with that id: ${key} (${n})`);
}

main()
  .then(() => pg.end())
  .catch(async (e) => {
    console.error(e);
    process.exitCode = 1;
    await pg.end();
  });
