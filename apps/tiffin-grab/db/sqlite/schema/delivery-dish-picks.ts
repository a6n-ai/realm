import { check, integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { updatableColumns } from "../columns";
import { sql } from "drizzle-orm";

import { dishes } from "./catalog";
import { deliveries } from "./deliveries";
import { organization } from "./organizations";

// Meals per dish on one delivery of a quantity order. Rows go with their delivery.
export const deliveryDishPicks = sqliteTable("delivery_dish_picks", {
  ...updatableColumns("ddp"),
  deliveryId: text("delivery_id").notNull().references(() => deliveries.id, { onDelete: "cascade" }),
  dishId: text("dish_id").notNull().references(() => dishes.id),
  // Chosen by the customer.
  quantity: integer("quantity").notNull().default(0),
  // Filled at the cutoff for the meals left unchosen.
  autoQuantity: integer("auto_quantity").notNull().default(0),
  // What a holiday closure copied onto this row.
  copiedQuantity: integer("copied_quantity"),
  organizationId: text("organization_id").references(() => organization.id),
}, (t) => [
  unique("delivery_dish_picks_delivery_dish_unique").on(t.deliveryId, t.dishId),
  check("delivery_dish_picks_quantity_positive", sql`${t.quantity} >= 0`),
  check("delivery_dish_picks_auto_quantity_positive", sql`${t.autoQuantity} >= 0`),
]);
