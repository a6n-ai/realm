// A real local D1 (workerd through wrangler's platform proxy) with the committed migrations applied.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getPlatformProxy } from "wrangler";
import { createDb } from "./client";

type D1Stmt = { bind(...v: unknown[]): D1Stmt; first<T>(): Promise<T | null>; all<T>(): Promise<{ results: T[] }>; run(): Promise<unknown> };
export type D1 = { prepare(q: string): D1Stmt; batch(s: D1Stmt[]): Promise<unknown[]> };

const MIGRATIONS = fileURLToPath(new URL("./migrations/", import.meta.url));

export async function openD1() {
  const proxy = await getPlatformProxy<{ DB: D1 }>({
    configPath: fileURLToPath(new URL("./wrangler.test.jsonc", import.meta.url)),
    persist: false,
  });
  const d1 = proxy.env.DB;
  const statements = readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .flatMap((f) => readFileSync(MIGRATIONS + f, "utf8").split("--> statement-breakpoint"))
    .map((s) => s.trim())
    .filter(Boolean);
  await d1.batch(statements.map((s) => d1.prepare(s)));
  // Every other row takes its app_id from this one.
  await d1
    .prepare("INSERT INTO app (id, app_id, created_at, updated_at, timezone, currency) VALUES ('aps_default', 'aps_default', 1, 1, 'Asia/Singapore', 'CAD')")
    .run();
  return { d1, db: createDb(d1), close: () => proxy.dispose() };
}
