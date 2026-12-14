import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { updatableColumns } from "../columns";


export const leadSources = sqliteTable("lead_sources", {
  ...updatableColumns("lsr"),
  key: text("key").notNull().unique(),
  label: text("label").notNull(),
  isInbound: integer("is_inbound", { mode: "boolean" }).notNull().default(true),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
});

export const leadSubsources = sqliteTable("lead_subsources", {
  ...updatableColumns("lss"),
  sourceId: text("source_id").notNull().references(() => leadSources.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  label: text("label").notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
}, (t) => [index("lead_subsources_source_idx").on(t.sourceId)]);
