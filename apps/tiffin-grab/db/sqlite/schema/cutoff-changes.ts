import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { updatableColumns } from "../columns";


// Delivery dates that close at another hour than app.cutoff_hour. untilDate null = permanent.
export const cutoffChanges = sqliteTable("cutoff_changes", {
  ...updatableColumns("cut"),
  fromDate: text("from_date").notNull(),
  untilDate: text("until_date"),
  hour: integer("hour").notNull(),
  cancelledAt: integer("cancelled_at"),
});
