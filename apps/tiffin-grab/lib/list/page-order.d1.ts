import { pageOrder } from "@foundry/database";
import { asc, desc, sql, type AnyColumn, type SQL, type SQLWrapper } from "drizzle-orm";

// Postgres puts NULLs last ascending and first descending; SQLite does the opposite.
export const pageOrderD1 = (dir: "asc" | "desc", by: AnyColumn | SQLWrapper, tiebreak: AnyColumn): SQL[] => [
  (dir === "desc" ? desc : asc)(sql`${by} is null`),
  ...pageOrder(dir, by, tiebreak),
];
