import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";

import { plansDef } from "./catalog";
import { organizationDef } from "./organizations";



export const categoryCostRatesDef = defineTable(
  "category_cost_rates",
  {
    ...c.updatable("ccr"),
    publicId: c.alias("public_id", "id"),
    category: c.text("category").notNull(),
    planId: c.ref("plan_id").references(() => plansDef.columns.id),
    tu: c.decimal("tu", 2),
    costBase: c.decimal("cost_base", 2).notNull().default("0.00"),
    costPerTu: c.decimal("cost_per_tu", 4).notNull().default("0.0000"),
    active: c.bool("active").notNull().default(true),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    unique("category_cost_rates_scope_unique").on((t) => sql`case when ${t.category} is null then '' else ${t.category} end`, (t) => sql`case when ${t.planId} is null then '' else ${t.planId} end`, (t) => sql`case when ${t.organizationId} is null then '' else ${t.organizationId} end`, (t) => sql`case when ${t.tu} is null then '' else ${t.tu} end`),
  ],
);
