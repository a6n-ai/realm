import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { baseColumns } from "../columns";

import { deliveries } from "./deliveries";
import { organization } from "./organizations";

// Every applied swap on a delivery. Which category pairs may swap is on category_swap_pairs. qtyFrom/qtyTo are
// pick-count deltas, snapshotted at apply so a later tuAmount edit cannot change a swap already applied.
export const deliveryCategorySwaps = sqliteTable("delivery_category_swaps", {
  ...baseColumns("dcs"),
  deliveryId: text("delivery_id")
    .notNull()
    .references(() => deliveries.id, { onDelete: "cascade" }),
  fromCategory: text("from_category").notNull(),
  toCategory: text("to_category").notNull(),
  qtyFrom: integer("qty_from").notNull(),
  qtyTo: integer("qty_to").notNull(),
  // Which composition row of fromCategory was given up: 0-based among that category's
  // meal_size_items in sortOrder (0 = Sabzi 12oz, 1 = Sabzi 8oz). NULL = the first row
  // still there, which is how every swap applied before this column behaves.
  fromRow: integer("from_row"),
  // The eating day this swap applies to; NULL = the trip's own delivery date.
  forDate: text("for_date"),
  // TU per received pick, snapshotted at apply from the pair's exchange override so a
  // later override edit can't resize this swap. NULL = natural exchange (legacy rows).
  receiveTu: text("receive_tu"),
  organizationId: text("organization_id").references(() => organization.id),
}, (t) => [
  // Not unique on (delivery, from, to): the same pair may stack; validateSwapStack bounds the total.
  index("delivery_category_swaps_delivery_idx").on(t.deliveryId),
  index("delivery_category_swaps_organization_idx").on(t.organizationId),
]);
