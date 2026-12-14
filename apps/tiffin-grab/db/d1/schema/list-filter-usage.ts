import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";

import { usersDef } from "./auth";
import { organizationDef } from "./organizations";



export const listFilterUsageDef = defineTable(
  "list_filter_usage",
  {
    ...c.base("lfu"),
    publicId: c.alias("public_id", "id"),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id, { onDelete: "cascade" }),
    organizationId: c.string("organization_id", 255).references(() => organizationDef.columns.id, { onDelete: "cascade" }),
    path: c.string("path", 255).notNull(),
    params: c.string("params", 255).notNull(),
    uses: c.int("uses").notNull().default(1),
    lastUsedAt: c.time("last_used_at").notNull(),
  },
  (t) => [
    unique("list_filter_usage_user_path_params_idx").on(t.userId, t.path, t.params),
    index("list_filter_usage_org_path_idx").on(t.organizationId, t.path),
  ],
);
