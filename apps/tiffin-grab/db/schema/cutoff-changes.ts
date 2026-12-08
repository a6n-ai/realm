import { updatableColumns } from "@foundry/database";
import { bigint, date, integer, pgTable } from "drizzle-orm/pg-core";

// Delivery dates that close at another hour than app.cutoff_hour. untilDate null = permanent.
export const cutoffChanges = pgTable("cutoff_changes", {
  ...updatableColumns("cut"),
  fromDate: date("from_date").notNull(),
  untilDate: date("until_date"),
  hour: integer("hour").notNull(),
  cancelledAt: bigint("cancelled_at", { mode: "number" }),
});
