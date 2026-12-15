import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { drizzle } from "drizzle-orm/d1";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { getPlatformProxy } from "wrangler";
import * as schema from "../schema/index";

export type D1Handle = Parameters<typeof drizzle>[0] & { batch(s: unknown[]): Promise<unknown>; prepare(q: string): { run(): Promise<unknown>; all<T>(): Promise<{ results: T[] }> }; exec(q: string): Promise<unknown> };

/** A fresh local D1 holding the baseline schema plus every `NNN-table.sql` file of an export, in order. */
export async function replayExport(dir: string) {
  const proxy = await getPlatformProxy<{ DB: D1Handle }>({ configPath: fileURLToPath(new URL("../spike/wrangler.jsonc", import.meta.url)), persist: false });
  const d1 = proxy.env.DB;
  const baseline = await generateSQLiteMigration(await generateSQLiteDrizzleJson({}), await generateSQLiteDrizzleJson(schema));
  await d1.batch(baseline.map((s: string) => d1.prepare(s)));
  let statements = 0;
  const failures: string[] = [];
  const files = readdirSync(dir).filter((f) => /^\d{3}-.*\.sql$/.test(f)).sort();
  for (const f of files) {
    const list = readFileSync(join(dir, f), "utf8").split(/;\n(?=INSERT INTO ")/).map((s) => s.trim()).filter(Boolean).map((s) => (s.endsWith(";") ? s : `${s};`));
    for (const st of list) {
      try {
        await d1.prepare(st).run();
        statements += 1;
      } catch (e) {
        failures.push(`${f}: ${(e as Error).message.slice(0, 160)}`);
      }
    }
  }
  return { d1, db: drizzle(d1, { schema }), files: files.length, statements, failures, close: () => proxy.dispose() };
}
