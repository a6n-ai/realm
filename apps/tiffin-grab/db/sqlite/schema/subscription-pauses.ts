import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { baseColumns } from "../columns";
import { sql } from "drizzle-orm";

import { orders } from "./orders";
import { users } from "./auth";
import { organization } from "./organizations";

// One row per pause action. resumedAt IS NULL == the single "open" pause that the
// one-active-pause guard and the auto-resume flip both key off of.
export const subscriptionPauses = sqliteTable("subscription_pauses", {
  ...baseColumns("pse"),
  orderId: text("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  fromDate: text("from_date").notNull(),
  untilDate: text("until_date").notNull(),
  isIndefinite: integer("is_indefinite", { mode: "boolean" }).notNull().default(false),
  // Delivery dates this pause action selected. Null on older range rows, which still
  // bill the calendar span. A day released before cutoff is listed in releasedDates.
  deliveryDates: text("delivery_dates", { mode: "json" }).$type<string[]>(),
  releasedDates: text("released_dates", { mode: "json" }).$type<string[]>().notNull().default(sql`'{}'::text[]`),
  resumedAt: integer("resumed_at", { mode: "timestamp_ms" }),
  resumedBy: text("resumed_by").references(() => users.id),
  organizationId: text("organization_id").references(() => organization.id),
}, (t) => [
  index("subscription_pauses_order_idx").on(t.orderId),
  // Partial UNIQUE index backs the one-open-pause guard at the DB level — an app-level
  // check alone would race under concurrent pause requests. The unique constraint makes a second OPEN row for
  // the same order impossible, independent of any app-level TOCTOU.
  uniqueIndex("subscription_pauses_one_open_unique").on(t.orderId).where(sql`resumed_at is null`),
  index("subscription_pauses_organization_idx").on(t.organizationId),
  index("subscription_pauses_resumed_by_idx").on(t.resumedBy),
]);
