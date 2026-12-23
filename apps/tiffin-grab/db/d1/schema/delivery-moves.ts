import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";

import { ordersDef } from "./orders";
import { deliveriesDef } from "./deliveries";
import { organizationDef } from "./organizations";



export const deliveryMovesDef = defineTable(
  "delivery_moves",
  {
    ...c.base("dmv"),
    publicId: c.alias("public_id", "id"),
    orderId: c.ref("order_id").notNull().references(() => ordersDef.columns.id, { onDelete: "cascade" }),
    fromDeliveryId: c.ref("from_delivery_id").references(() => deliveriesDef.columns.id, { onDelete: "cascade" }),
    toDeliveryId: c.ref("to_delivery_id").notNull().references(() => deliveriesDef.columns.id, { onDelete: "cascade" }),
    fromEatDate: c.string("from_eat_date", 10),
    toEatDate: c.string("to_eat_date", 10).notNull(),
    organizationId: c.string("organization_id", 255).references(() => organizationDef.columns.id),
  },
  (t) => [
    index("delivery_moves_order_idx").on(t.orderId),
    index("delivery_moves_from_idx").on(t.fromDeliveryId),
    index("delivery_moves_to_idx").on(t.toDeliveryId),
    index("delivery_moves_organization_idx").on(t.organizationId),
  ],
);
