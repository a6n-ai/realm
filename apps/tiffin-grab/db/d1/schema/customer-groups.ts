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

// Relay holds the contact lists. This keeps what Relay does not: when people agreed, and the filter, group or coin grant a list is made from.
export const relayListsDef = defineTable(
  "relay_lists",
  {
    ...c.updatable("rls"),
    listId: c.string("list_id", 64).notNull(),
    consentAt: c.time("consent_at").notNull(),
    segmentDef: c.json<Record<string, unknown>>("segment_def"),
    groupId: c.ref("group_id").references(() => customerGroupsDef.columns.id),
    actionId: c.ref("action_id").references(() => customerGroupActionsDef.columns.id),
  },
  (t) => [
    unique("relay_lists_list_uq").on(t.listId),
    unique("relay_lists_group_uq").on(t.groupId),
    unique("relay_lists_action_uq").on(t.actionId),
  ],
);
