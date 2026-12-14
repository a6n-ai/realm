import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sqliteEnum } from "../enum";
import { baseColumns } from "../columns";

import { users } from "./auth";

// Which staff-facing section a "seen" marker applies to. The sidebar dot is
// derived per section from max(created_at) > seen_at — no per-row read receipts.
export const sectionKind = sqliteEnum("section_kind", ["tickets", "inquiries", "customers", "payments"]);

export const sectionSeen = sqliteTable("section_seen", {
  ...baseColumns("ssn"),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  section: sectionKind("section").notNull(),
  seenAt: integer("seen_at").notNull(),
}, (t) => [
  uniqueIndex("section_seen_user_section_idx").on(t.userId, t.section),
]);
