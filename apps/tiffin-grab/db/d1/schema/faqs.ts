import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";

import { organizationDef } from "./organizations";



export const publicFaqsDef = defineTable(
  "public_faqs",
  {
    ...c.updatable("faq"),
    publicId: c.alias("public_id", "id"),
    question: c.text("question").notNull(),
    answer: c.text("answer").notNull(),
    sortOrder: c.int("sort_order").notNull().default(0),
    active: c.bool("active").notNull().default(true),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
    site: c.text("site").notNull().default("tiffingrab"),
  },
);
