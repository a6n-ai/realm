import { updatableColumns } from "@foundry/database";
import { boolean, integer, pgTable, text } from "drizzle-orm/pg-core";
import { organization } from "./organizations";

/**
 * Public-site FAQ (/faq), edited in Settings -> Public Website. organizationId null = shared brand default;
 * an org with its own rows sees only those (listPublicFaqs).
 */
export const publicFaqs = pgTable("public_faqs", {
  ...updatableColumns("faq"),
  question: text("question").notNull(),
  answer: text("answer").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
  organizationId: text("organization_id").references(() => organization.id),
  // Which public site shows the row: a Brand key (lib/brand.ts).
  site: text("site").notNull().default("tiffingrab"),
});
