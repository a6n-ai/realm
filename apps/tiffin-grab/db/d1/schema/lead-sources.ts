import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";





export const leadSourcesDef = defineTable(
  "lead_sources",
  {
    ...c.updatable("lsr"),
    publicId: c.alias("public_id", "id"),
    key: c.string("key", 255).notNull(),
    label: c.text("label").notNull(),
    isInbound: c.bool("is_inbound").notNull().default(true),
    active: c.bool("active").notNull().default(true),
  },
  (t) => [
    unique("lead_sources_key_uq").on(t.key),
  ],
);

export const leadSubsourcesDef = defineTable(
  "lead_subsources",
  {
    ...c.updatable("lss"),
    publicId: c.alias("public_id", "id"),
    sourceId: c.ref("source_id").notNull().references(() => leadSourcesDef.columns.id, { onDelete: "cascade" }),
    key: c.text("key").notNull(),
    label: c.text("label").notNull(),
    active: c.bool("active").notNull().default(true),
  },
  (t) => [
    index("lead_subsources_source_idx").on(t.sourceId),
  ],
);
