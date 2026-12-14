import { index, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { baseColumns } from "../columns";

import { deliveries } from "./deliveries";
import { orders } from "./orders";
import { organization } from "./organizations";

// One row per tiffin the customer moved: it stopped being eaten on from_eat_date (on
// from_delivery_id) and is now eaten on to_eat_date, riding to_delivery_id with that day's menu.
// It answers "Fri: moved to Wed" / "Wed: + Fri's tiffin", and it is what makes a moved tiffin
// immovable: a day's movable tiffins = its count on the trip minus rows here landing on it.
// NULL from_* = a pooled tiffin scheduled onto an existing trip (it came from the pool, not a day).
export const deliveryMoves = sqliteTable("delivery_moves", {
  ...baseColumns("dmv"),
  orderId: text("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  fromDeliveryId: text("from_delivery_id").references(() => deliveries.id, { onDelete: "cascade" }),
  toDeliveryId: text("to_delivery_id").notNull().references(() => deliveries.id, { onDelete: "cascade" }),
  fromEatDate: text("from_eat_date"),
  toEatDate: text("to_eat_date").notNull(),
  organizationId: text("organization_id").references(() => organization.id),
}, (t) => [
  index("delivery_moves_order_idx").on(t.orderId),
  index("delivery_moves_from_idx").on(t.fromDeliveryId),
  index("delivery_moves_to_idx").on(t.toDeliveryId),
  index("delivery_moves_organization_idx").on(t.organizationId),
]);
