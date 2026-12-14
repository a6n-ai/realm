// One-off codemod: db/schema (pg-core) -> db/sqlite/schema (sqlite-core). Prints what it could not convert.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

const IN = "db/schema";
const OUT = "db/sqlite/schema";
mkdirSync(OUT, { recursive: true });
const todo: string[] = [];

for (const f of readdirSync(IN).filter((x) => x.endsWith(".ts"))) {
  let s = readFileSync(`${IN}/${f}`, "utf8");
  const note = (why: string) => todo.push(`${f}: ${why}`);

  // column builders (order matters: most specific first)
  s = s.replace(/bigint\(("[\w]+"),\s*\{\s*mode:\s*"bigint"\s*\}\)/g, "text($1)");
  s = s.replace(/bigint\(("[\w]+"),\s*\{\s*mode:\s*"number"\s*\}\)/g, "integer($1)");
  s = s.replace(/bigserial\(("[\w]+"),[^)]*\)\.primaryKey\(\)/g, 'integer($1).primaryKey({ autoIncrement: true })');
  // SQLite UNIQUE treats NULLs as distinct; nullsNotDistinct becomes a unique index over coalesce(org, '').
  s = s.replace(/unique\(("[\w]+")\)\.on\(t\.organizationId, (t\.\w+)\)\.nullsNotDistinct\(\)/g, 'uniqueIndex($1).on(sql`coalesce(${t.organizationId}, \'\')`, $2)');
  s = s.replace(/\.op\("[\w]+"\)/g, "");
  s = s.replace(/(t\.\w+)\.desc\(\)/g, "sql`${$1} desc`");
  s = s.replace(/bigint\(("[\w]+")\)/g, (m, n) => (note(`bigint without mode ${n}`), `integer(${n})`));
  s = s.replace(/boolean\(("[\w]+")\)/g, 'integer($1, { mode: "boolean" })');
  s = s.replace(/timestamp\(("[\w]+")[^)]*\)/g, 'integer($1, { mode: "timestamp_ms" })');
  s = s.replace(/\.defaultNow\(\)/g, ".default(sql`(unixepoch() * 1000)`)");
  s = s.replace(/numeric\(("[\w]+")[^)]*\)/g, "text($1)");
  s = s.replace(/jsonb\(("[\w]+")\)/g, 'text($1, { mode: "json" })');
  s = s.replace(/\bdate\(("[\w]+")\)/g, "text($1)");
  s = s.replace(/doublePrecision\(("[\w]+")\)/g, "real($1)");
  s = s.replace(/(text\("[\w]+"\))\.array\(\)/g, '$1.$type<string[]>()'); // json text, see below
  s = s.replace(/text\(("[\w]+")\)\.\$type<string\[\]>\(\)/g, 'text($1, { mode: "json" }).$type<string[]>()');
  s = s.replace(/integer\(("[\w]+")\)\.array\(\)/g, 'text($1, { mode: "json" }).$type<number[]>()');
  s = s.replace(/AnyPgColumn/g, "AnySQLiteColumn");
  s = s.replace(/\bpgEnum\(/g, "sqliteEnum(");
  s = s.replace(/\bpgTable\(/g, "sqliteTable(");

  // things a regex cannot settle
  for (const m of s.matchAll(/::\w+(\[\])?|current_app_id\(\)|next_id\(\)|\bnow\(\)/g)) note(`pg-ism ${m[0]}`);
  for (const m of s.matchAll(/pgView|pgSchema|customType|uuid\(|serial\(/g)) note(`manual ${m[0]}`);

  // imports
  const sqliteNames = new Set<string>();
  s = s.replace(/import\s*\{([^}]*)\}\s*from\s*"drizzle-orm\/pg-core";?/g, (_, list: string) => {
    for (const raw of list.split(",").map((x) => x.trim()).filter(Boolean)) {
      if (["bigint", "boolean", "timestamp", "numeric", "jsonb", "date", "doublePrecision", "pgEnum", "pgTable", "smallint"].includes(raw)) continue;
      sqliteNames.add(raw.replace("AnyPgColumn", "AnySQLiteColumn"));
    }
    return "";
  });
  if (/uniqueIndex\(/.test(s)) sqliteNames.add("uniqueIndex");
  const uses = (n: string) => new RegExp(`\\b${n}\\(`).test(s);
  for (const n of ["integer", "text", "real"]) if (uses(n)) sqliteNames.add(n);
  if (/sqliteTable\(/.test(s)) sqliteNames.add("sqliteTable");
  const head: string[] = [];
  if (sqliteNames.size) head.push(`import { ${[...sqliteNames].sort().join(", ")} } from "drizzle-orm/sqlite-core";`);
  if (/\bsql`/.test(s) && !/import\s*\{[^}]*\bsql\b[^}]*\}\s*from\s*"drizzle-orm"/.test(s)) head.push('import { sql } from "drizzle-orm";');
  if (/sqliteEnum\(/.test(s)) head.push('import { sqliteEnum } from "../enum";');
  s = s.replace(/from "@foundry\/database"/g, 'from "../columns"');
  s = head.join("\n") + "\n" + s;
  writeFileSync(`${OUT}/${f}`, s);
}
console.log(todo.length ? todo.join("\n") : "clean");
