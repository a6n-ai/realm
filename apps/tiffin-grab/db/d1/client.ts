import { drizzle, type DrizzleD1Database } from "drizzle-orm/d1";
import { getCloudflareContext } from "@/lib/runtime/cloudflare-context";
import * as schema from "./schema";

export type Db = DrizzleD1Database<typeof schema>;
/** D1 has no interactive transactions: a Tx is the same handle, and multi-statement work goes through `db.batch`. */
export type Tx = Db;

let bound: Db | null = null;
/** Tests hand in the D1 of their own harness; production reads the Worker binding. */
export function bindDbForTests(d: Db | null): void {
  bound = d;
}

function resolve(): Db {
  return bound ?? drizzle(getCloudflareContext().env.DB as Parameters<typeof drizzle>[0], { schema });
}

export const db = new Proxy({} as Db, {
  get(_t, key) {
    const d = resolve() as unknown as Record<PropertyKey, unknown>;
    const v = d[key];
    return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(d) : v;
  },
});
