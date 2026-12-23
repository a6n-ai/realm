import type { Db } from "@/db/d1/client";

/** A D1 service function (db first) as the pages call it: the database already bound, the other arguments left. */
export type Bound<F> = F extends (db: Db, ...args: infer A) => infer R ? (...args: A) => R : never;
