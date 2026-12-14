import { inArray, sql, type Column, type SQL } from "drizzle-orm";
import { noVisibleOrgs, sees, type Visible } from "./org-scope";

export { noVisibleOrgs, sees, type Visible };

// "all" is unscoped; an empty list matches nothing (fail closed), never an unscoped query.
// json_each keeps large org lists under D1's 100-parameter limit.
export const orgScope = (column: Column, visible: Visible): SQL | undefined =>
  visible === "all"
    ? undefined
    : visible.length === 0
      ? sql`1 = 0`
      : visible.length <= 90
        ? inArray(column, visible)
        : sql`${column} in (select value from json_each(${JSON.stringify(visible)}))`;
