import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";





export const leadCountersDef = defineTable(
  "lead_counters",
  {
    id: c.id("lea"),
    orgKey: c.string("org_key", 255).notNull(),
    lastNumber: c.int("last_number").notNull().default(0),
  },
  (t) => [
    unique("lead_counters_orgKey_pk").on(t.orgKey),
  ],
);
