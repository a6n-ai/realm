import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";

import { organizationDef } from "./organizations";



export const deliveryExtraTiffinsDef = defineTable(
  "delivery_extra_tiffins",
  {
    ...c.base("dxt"),
    publicId: c.alias("public_id", "id"),
    deliveryId: c.ref("delivery_id"),
    eatDate: c.string("eat_date", 10).notNull(),
    organizationId: c.string("organization_id", 255).references(() => organizationDef.columns.id),
  },
  (t) => [
    index("delivery_extra_tiffins_delivery_idx").on(t.deliveryId),
    index("delivery_extra_tiffins_organization_idx").on(t.organizationId),
  ],
);
