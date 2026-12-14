import { index, integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { baseColumns, updatableColumns } from "../columns";

import { users } from "./auth";

// DB tables keep their original coin_grant_* names; renaming would make drizzle-kit prompt.
// A saved set of customers. contactListPublicId links the relay list built lazily for emailing.
export const customerGroups = sqliteTable("coin_grant_groups", {
  ...updatableColumns("cgg"),
  name: text("name").notNull(),
  filters: text("filters", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
  memberCount: integer("member_count").notNull().default(0),
  contactListPublicId: text("contact_list_public_id"),
  // legacy: drop after backfill into customer_group_actions
  coins: integer("coins"),
  memo: text("memo"),
  awardedCount: integer("awarded_count").notNull().default(0),
  cappedCount: integer("capped_count").notNull().default(0),
  noEmailCount: integer("no_email_count").notNull().default(0),
});

export const customerGroupMembers = sqliteTable("coin_grant_group_members", {
  ...baseColumns("cgm"),
  groupId: text("group_id").notNull().references(() => customerGroups.id),
  userId: text("user_id").notNull().references(() => users.id),
  // legacy: drop after backfill into customer_group_actions
  awarded: integer("awarded", { mode: "boolean" }),
}, (t) => [unique("coin_grant_group_members_group_user_unique").on(t.groupId, t.userId)]);

// One row per thing done to a group (kind: "coins" | "email" | ...), params in, result out.
export const customerGroupActions = sqliteTable("customer_group_actions", {
  ...updatableColumns("cga"),
  groupId: text("group_id").notNull().references(() => customerGroups.id),
  kind: text("kind").notNull(),
  params: text("params", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
  result: text("result", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
}, (t) => [index("customer_group_actions_group_created_idx").on(t.groupId, t.createdAt)]);
