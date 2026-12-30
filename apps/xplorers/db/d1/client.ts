import { drizzle, type DrizzleD1Database } from "drizzle-orm/d1";
import { getCloudflareContext } from "@/lib/runtime/cloudflare-context";
import * as schema from "./schema";

export type Db = DrizzleD1Database<typeof schema>;

let bound: Db | null = null;
/** Scripts and tests hand in a local D1; the Worker reads its binding. */
export function bindDb(d: Db | null): void {
  bound = d;
}

export const createDb = (d1: unknown): Db => drizzle(d1 as Parameters<typeof drizzle>[0], { schema });

function resolve(): Db {
  return bound ?? createDb(getCloudflareContext().env.DB);
}

export const db = new Proxy({} as Db, {
  get(_t, key) {
    const d = resolve() as unknown as Record<PropertyKey, unknown>;
    const v = d[key];
    return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(d) : v;
  },
});
export { schema };
