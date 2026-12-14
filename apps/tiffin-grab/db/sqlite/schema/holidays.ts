import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { updatableColumns } from "../columns";

import { organization } from "./organizations";

// One row per closed day per organization. Deliveries on that date are paused and tagged
// (deliveries.holiday_id) and an ordinary delivery per eating day is added at plan end
// (lib/deliveries/holiday-apply.ts). A past-dated row may exist for display only.
export const holidays = sqliteTable("holidays", {
  ...updatableColumns("hol"),
  organizationId: text("organization_id").notNull().references(() => organization.id),
  date: text("date").notNull(),
  name: text("name").notNull(),
  notifiedAt: integer("notified_at"),
}, (t) => [
  uniqueIndex("holidays_organization_date_unique").on(t.organizationId, t.date),
  index("holidays_date_idx").on(t.date),
]);
