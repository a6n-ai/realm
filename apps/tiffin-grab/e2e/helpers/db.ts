import { randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

// The local D1 the preview Worker runs on (E2E_D1=1). Specs read and seed it directly, as they once did Postgres.
const DIR = path.join(process.cwd(), ".wrangler/e2e/v3/d1/miniflare-D1DatabaseObject");

function dbFile(): string {
  const file = readdirSync(DIR).find((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite");
  if (!file) throw new Error(`no D1 database under ${DIR}; run the e2e seed first`);
  return path.join(DIR, file);
}

class Ident { constructor(readonly name: string) {} }
class List { constructor(readonly items: unknown[]) {} }

export type Sql = {
  <T extends unknown[] = Record<string, any>[]>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T>;
  (name: string): Ident;
  (items: unknown[]): List;
  json(value: unknown): string;
  end(): Promise<void>;
};

const bindable = (v: unknown): SQLInputValue => {
  if (v === undefined || v === null) return null;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (v instanceof Date) return v.getTime();
  if (typeof v === "object") return JSON.stringify(v);
  return v as SQLInputValue;
};

// D1 has no public_id column to write: it is a generated alias of id.
const forD1 = (q: string) =>
  q
    .replace(/(insert\s+into\s+\w+\s*\()([^)]*)\)/gi, (_m, head: string, cols: string) => `${head}${cols.replace(/\bpublic_id\b/g, "id")})`)
    .replace(/(on\s+conflict\s*\()([^)]*)\)/gi, (_m, head: string, cols: string) => `${head}${cols.replace(/\bpublic_id\b/g, "id")})`)
    .replace(/::\w+(\[\])?/g, "");

/** A postgres.js-shaped tagged template over the local D1 file. Only the idioms the specs use. */
export function openDb(): Sql {
  const db = new DatabaseSync(dbFile());
  db.exec("pragma busy_timeout = 15000");
  const run = (strings: TemplateStringsArray, values: unknown[]) => {
    let text = strings[0]!;
    const params: SQLInputValue[] = [];
    values.forEach((v, i) => {
      if (v instanceof Ident) text += `"${v.name.replace(/"/g, '""')}"`;
      else if (v instanceof List) {
        text += `(${v.items.map(() => "?").join(", ")})`;
        params.push(...v.items.map(bindable));
      } else {
        text += "?";
        params.push(bindable(v));
      }
      text += strings[i + 1]!;
    });
    const q = forD1(text);
    const stmt = db.prepare(q);
    if (/^\s*(select|with|pragma)\b/i.test(q) || /\breturning\b/i.test(q)) return stmt.all(...params) as Record<string, unknown>[];
    stmt.run(...params);
    return [];
  };
  const sql = ((first: TemplateStringsArray | string | unknown[], ...values: unknown[]) => {
    if (typeof first === "string") return new Ident(first);
    if (Array.isArray(first) && !("raw" in first)) return new List(first);
    return Promise.resolve().then(() => run(first as TemplateStringsArray, values));
  }) as unknown as Sql;
  sql.json = (value) => JSON.stringify(value);
  sql.end = async () => { db.close(); };
  return sql;
}

export const throwawayDb = openDb;

/** A fresh text id, as the app makes them. */
export const newId = (prefix: string) => `${prefix}_${randomBytes(6).toString("hex")}`;

/** Copies a row (as `select t.*` returns it) into the same table with some columns replaced; generated columns are left out. */
export async function cloneRow(sql: Sql, table: string, row: Record<string, unknown>, overrides: Record<string, unknown>): Promise<Record<string, any>> {
  const meta = await sql<{ name: string; hidden: number }[]>`select name, hidden from pragma_table_xinfo(${table})`;
  const cols = meta.filter((c) => c.hidden < 2).map((c) => c.name);
  const values = cols.map((c) => (c in overrides ? overrides[c] : row[c]));
  const parts = [`insert into "${table}" (${cols.map((c) => `"${c}"`).join(", ")}) values (`, ...cols.slice(1).map(() => ", "), ") returning *"];
  const [copy] = await sql(Object.assign([...parts], { raw: parts }) as unknown as TemplateStringsArray, ...values);
  return copy!;
}
