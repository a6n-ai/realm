import type { Db } from "@/db/d1/client";
import { db } from "@/db/d1/client";

type AfterDb<F> = F extends (db: Db, ...args: infer A) => infer R ? (...args: A) => R : never;

/** A db-first D1 function with the Worker's database bound, keeping the arguments the Postgres version took. */
export const bindDb =
  <F extends (db: Db, ...args: never[]) => unknown>(f: F): AfterDb<F> =>
  ((...args: unknown[]) => (f as unknown as (db: Db, ...a: unknown[]) => unknown)(db, ...args)) as AfterDb<F>;
