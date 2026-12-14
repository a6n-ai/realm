import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";

import { ordersDef } from "./orders";
import { usersDef } from "./auth";
import { organizationDef } from "./organizations";



export const subscriptionPausesDef = defineTable(
  "subscription_pauses",
  {
    ...c.base("pse"),
    publicId: c.alias("public_id", "id"),
    orderId: c.ref("order_id").notNull().references(() => ordersDef.columns.id, { onDelete: "cascade" }),
    fromDate: c.string("from_date", 10).notNull(),
    untilDate: c.string("until_date", 10).notNull(),
    isIndefinite: c.bool("is_indefinite").notNull().default(false),
    deliveryDates: c.json<string[]>("delivery_dates"),
    releasedDates: c.json<string[]>("released_dates").notNull().default([]),
    resumedAt: c.timestamp("resumed_at"),
    resumedBy: c.ref("resumed_by").references(() => usersDef.columns.id),
    organizationId: c.string("organization_id", 255).references(() => organizationDef.columns.id),
  },
  (t) => [
    index("subscription_pauses_order_idx").on(t.orderId),
    unique("subscription_pauses_one_open_unique").on(t.orderId).where((t) => sql`resumed_at is null`),
    index("subscription_pauses_organization_idx").on(t.organizationId),
    index("subscription_pauses_resumed_by_idx").on(t.resumedBy),
  ],
);
