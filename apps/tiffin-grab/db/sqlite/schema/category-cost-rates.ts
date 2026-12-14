import { integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { updatableColumns } from "../columns";

import { plans } from "./catalog";
import { organization } from "./organizations";

// Internal food cost per pick: cost_base + cost_per_tu * tu. Never shown to customers.
// Lookup: (org, plan) > (org, any plan) > (any org, plan) > (any org, any plan); within one, the exact size beats the any-size row.
export const categoryCostRates = sqliteTable("category_cost_rates", {
  ...updatableColumns("ccr"),
  // Soft ref to dish_categories.key (mirrors addons.category).
  category: text("category").notNull(),
  // Null = every plan.
  planId: text("plan_id").references(() => plans.id),
  // Portion size this row prices, in TU. Null = every size without its own row.
  tu: text("tu"),
  costBase: text("cost_base").notNull().default("0"),
  costPerTu: text("cost_per_tu").notNull().default("0"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  // Null = app-wide rate.
  organizationId: text("organization_id").references(() => organization.id),
}, (t) => [
  unique("category_cost_rates_scope_unique").on(t.category, t.planId, t.organizationId, t.tu).nullsNotDistinct(),
]);
