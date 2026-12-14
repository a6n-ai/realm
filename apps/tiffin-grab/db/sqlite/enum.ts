import { text } from "drizzle-orm/sqlite-core";

/** Same call shape as `pgEnum`: `const status = sqliteEnum("status", [...]); status("col")`. SQLite has no enum type, so it is text typed to the values. */
export function sqliteEnum<const V extends readonly [string, ...string[]]>(_name: string, values: V) {
  const col = (name: string) => text(name, { enum: values });
  return Object.assign(col, { enumValues: values });
}
