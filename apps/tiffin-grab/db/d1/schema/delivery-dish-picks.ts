import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";

import { deliveriesDef } from "./deliveries";
import { dishesDef } from "./catalog";
import { organizationDef } from "./organizations";



export const deliveryDishPicksDef = defineTable(
  "delivery_dish_picks",
  {
    ...c.updatable("ddp"),
    publicId: c.alias("public_id", "id"),
    deliveryId: c.ref("delivery_id").notNull().references(() => deliveriesDef.columns.id, { onDelete: "cascade" }),
    dishId: c.ref("dish_id").notNull().references(() => dishesDef.columns.id),
    quantity: c.int("quantity").notNull().default(0),
    autoQuantity: c.int("auto_quantity").notNull().default(0),
    copiedQuantity: c.int("copied_quantity"),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    unique("delivery_dish_picks_delivery_dish_unique").on(t.deliveryId, t.dishId),
    check("delivery_dish_picks_quantity_positive", (t) => sql`${t.quantity} >= 0`),
    check("delivery_dish_picks_auto_quantity_positive", (t) => sql`${t.autoQuantity} >= 0`),
  ],
);
