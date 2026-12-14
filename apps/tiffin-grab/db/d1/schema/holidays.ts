import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";

import { organizationDef } from "./organizations";



export const holidaysDef = defineTable(
  "holidays",
  {
    ...c.updatable("hol"),
    publicId: c.alias("public_id", "id"),
    organizationId: c.string("organization_id", 255).notNull().references(() => organizationDef.columns.id),
    date: c.string("date", 10).notNull(),
    name: c.text("name").notNull(),
    notifiedAt: c.time("notified_at"),
  },
  (t) => [
    unique("holidays_organization_date_unique").on(t.organizationId, t.date),
    index("holidays_date_idx").on(t.date),
  ],
);
