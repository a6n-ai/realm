import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";

import { usersDef } from "./auth";



export const customerGroupsDef = defineTable(
  "coin_grant_groups",
  {
    ...c.updatable("cgg"),
    publicId: c.alias("public_id", "id"),
    name: c.text("name").notNull(),
    filters: c.json<Record<string, unknown>>("filters").notNull(),
    memberCount: c.int("member_count").notNull().default(0),
    contactListPublicId: c.text("contact_list_public_id"),
    coins: c.int("coins"),
    memo: c.text("memo"),
    awardedCount: c.int("awarded_count").notNull().default(0),
    cappedCount: c.int("capped_count").notNull().default(0),
    noEmailCount: c.int("no_email_count").notNull().default(0),
  },
);

export const customerGroupMembersDef = defineTable(
  "coin_grant_group_members",
  {
    ...c.base("cgm"),
    publicId: c.alias("public_id", "id"),
    groupId: c.ref("group_id").notNull().references(() => customerGroupsDef.columns.id),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id),
    awarded: c.bool("awarded"),
  },
  (t) => [
    unique("coin_grant_group_members_group_user_unique").on(t.groupId, t.userId),
  ],
);

export const customerGroupActionsDef = defineTable(
  "customer_group_actions",
  {
    ...c.updatable("cga"),
    publicId: c.alias("public_id", "id"),
    groupId: c.ref("group_id").notNull().references(() => customerGroupsDef.columns.id),
    kind: c.text("kind").notNull(),
    params: c.json<Record<string, unknown>>("params").notNull().default({}),
    result: c.json<Record<string, unknown>>("result").notNull().default({}),
  },
  (t) => [
    index("customer_group_actions_group_created_idx").on(t.groupId, t.createdAt),
  ],
);
