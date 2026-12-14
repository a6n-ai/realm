import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";

import { usersDef } from "./auth";



export const sectionSeenDef = defineTable(
  "section_seen",
  {
    ...c.base("ssn"),
    publicId: c.alias("public_id", "id"),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id, { onDelete: "cascade" }),
    section: c.string("section", 64).$type<(typeof sectionKind.enumValues)[number]>().notNull(),
    seenAt: c.time("seen_at").notNull(),
  },
  (t) => [
    unique("section_seen_user_section_idx").on(t.userId, t.section),
    check("section_seen_section_enum", (t) => oneOf(t.section, sectionKind.enumValues)),
  ],
);

export const sectionKind = { enumValues: ["tickets", "inquiries", "customers", "payments"] as const };
