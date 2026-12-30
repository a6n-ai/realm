/** Shared by the one-off Postgres to D1 copy and its check. Delete with them once the Postgres data is gone. */
import { getTableColumns, is } from "drizzle-orm";
import { getTableConfig, SQLiteTable } from "drizzle-orm/sqlite-core";
import postgres from "postgres";
import * as schema from "../../db/d1/schema";

/** Parents before children, so foreign keys hold as rows go in. */
export function orderedTables(): SQLiteTable[] {
  const all = (Object.values(schema) as unknown[]).filter((t): t is SQLiteTable => is(t, SQLiteTable));
  const done = new Set<SQLiteTable>();
  const out: SQLiteTable[] = [];
  const visit = (t: SQLiteTable, path: Set<SQLiteTable>) => {
    if (done.has(t) || path.has(t)) return;
    path.add(t);
    for (const fk of getTableConfig(t).foreignKeys) visit(fk.reference().foreignTable as SQLiteTable, path);
    path.delete(t);
    done.add(t);
    out.push(t);
  };
  for (const t of all) visit(t, new Set());
  return out;
}

export const tableName = (t: SQLiteTable) => getTableConfig(t).name;

/** Stored columns only: `public_id` is a generated alias on D1. */
export const storedColumns = (t: SQLiteTable) => Object.entries(getTableColumns(t)).filter(([, c]) => !c.generated);

export function sourceDatabase() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL (the Postgres to read) is required");
  return postgres(url, {
    max: 1,
    types: {
      // Keep calendar days as text, and read zone-less timestamps as UTC.
      day: { to: 1082, from: [1082], serialize: (v: string) => v, parse: (v: string) => v },
      wall: { to: 1114, from: [1114], serialize: (v: string) => v, parse: (v: string) => new Date(`${v.replace(" ", "T")}Z`) },
    },
  });
}
