import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";





export const cutoffChangesDef = defineTable(
  "cutoff_changes",
  {
    ...c.updatable("cut"),
    publicId: c.alias("public_id", "id"),
    fromDate: c.string("from_date", 10).notNull(),
    untilDate: c.string("until_date", 10),
    hour: c.int("hour").notNull(),
    cancelledAt: c.time("cancelled_at"),
  },
);
