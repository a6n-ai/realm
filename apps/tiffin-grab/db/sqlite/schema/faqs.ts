import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { updatableColumns } from "../columns";

import { organization } from "./organizations";

/**
 * Public-site FAQ (/faq), edited in Settings -> Public Website. organizationId null = shared brand default;
 * an org with its own rows sees only those (listPublicFaqs).
 */
export const publicFaqs = sqliteTable("public_faqs", {
  ...updatableColumns("faq"),
  question: text("question").notNull(),
  answer: text("answer").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  organizationId: text("organization_id").references(() => organization.id),
  // Which public site shows the row: a Brand key (lib/brand.ts).
  site: text("site").notNull().default("tiffingrab"),
});
