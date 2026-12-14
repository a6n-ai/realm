import type { D1Database } from "@cloudflare/workers-types";
// A real local D1 (workerd through wrangler's platform proxy) with the generated baseline applied.
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { drizzle } from "drizzle-orm/d1";
import { fileURLToPath } from "node:url";
import { getPlatformProxy } from "wrangler";
import * as schema from "../schema/index";

export async function openD1() {
  const proxy = await getPlatformProxy<{ DB: D1Database }>({
    configPath: fileURLToPath(new URL("./wrangler.jsonc", import.meta.url)),
    persist: false,
  });
  const statements = await generateSQLiteMigration(await generateSQLiteDrizzleJson({}), await generateSQLiteDrizzleJson(schema));
  await proxy.env.DB.batch(statements.map((s) => proxy.env.DB.prepare(s)));
  return { d1: proxy.env.DB, db: drizzle(proxy.env.DB, { schema }), close: () => proxy.dispose() };
}
