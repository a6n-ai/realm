import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";

import { deliveryFrequenciesDef } from "./catalog";
import { organizationDef } from "./organizations";



export const trialSettingsDef = defineTable(
  "trial_settings",
  {
    ...c.updatable("trs"),
    publicId: c.alias("public_id", "id"),
    deliveryFrequencyId: c.ref("delivery_frequency_id").references(() => deliveryFrequenciesDef.columns.id),
    maxDays: c.int("max_days"),
    foodCategory: c.text("food_category").notNull().default("tiffin"),
    minUnits: c.int("min_units"),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    unique("trial_settings_organization_category_unique").on((t) => sql`case when ${t.organizationId} is null then '' else ${t.organizationId} end`, (t) => sql`case when ${t.foodCategory} is null then '' else ${t.foodCategory} end`),
  ],
);
