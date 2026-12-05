import { updatableColumns } from "@foundry/database";
import { sql } from "drizzle-orm";
import { bigint, check, integer, pgTable, text, unique } from "drizzle-orm/pg-core";
import { dishes } from "./catalog";
import { deliveries } from "./deliveries";
import { organization } from "./organizations";

// Meals per dish on one delivery of a quantity order. Rows go with their delivery.
export const deliveryDishPicks = pgTable("delivery_dish_picks", {
  ...updatableColumns("ddp"),
  deliveryId: bigint("delivery_id", { mode: "bigint" }).notNull().references(() => deliveries.id, { onDelete: "cascade" }),
  dishId: bigint("dish_id", { mode: "bigint" }).notNull().references(() => dishes.id),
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
