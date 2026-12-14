import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";

import { organizationDef } from "./organizations";



export const deliveryCategorySwapsDef = defineTable(
  "delivery_category_swaps",
  {
    ...c.base("dcs"),
    publicId: c.alias("public_id", "id"),
    deliveryId: c.ref("delivery_id"),
    fromCategory: c.text("from_category").notNull(),
    toCategory: c.text("to_category").notNull(),
    qtyFrom: c.int("qty_from").notNull(),
    qtyTo: c.int("qty_to").notNull(),
    fromRow: c.int("from_row"),
    forDate: c.string("for_date", 10),
    receiveTu: c.real("receive_tu"), // TU per received pick, a number in the app (Postgres numeric mode "number")
    organizationId: c.string("organization_id", 255).references(() => organizationDef.columns.id),
  },
  (t) => [
    index("delivery_category_swaps_delivery_idx").on(t.deliveryId),
    index("delivery_category_swaps_organization_idx").on(t.organizationId),
  ],
);
