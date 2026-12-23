import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";

import { usersDef } from "./auth";
import { leadSourcesDef } from "./lead-sources";
import { organizationDef } from "./organizations";



export const ownerPoolDef = defineTable(
  "owner_pool",
  {
    ...c.updatable("iuc"),
    publicId: c.alias("public_id", "id"),
    entity: c.string("entity", 64).$type<(typeof ownerEntity.enumValues)[number]>().notNull().default("inquiry"),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id, { onDelete: "cascade" }),
    sourceId: c.ref("source_id").references(() => leadSourcesDef.columns.id, { onDelete: "cascade" }),
    weight: c.int("weight").notNull().default(1),
    organizationId: c.string("organization_id", 255).references(() => organizationDef.columns.id),
  },
  (t) => [
    unique("owner_pool_entity_user_source_unique").on(t.entity, t.userId, t.sourceId),
    index("owner_pool_source_idx").on(t.sourceId),
    index("owner_pool_organization_idx").on(t.organizationId),
    check("owner_pool_entity_enum", (t) => oneOf(t.entity, ownerEntity.enumValues)),
  ],
);

export const ownerEntity = { enumValues: ["inquiry", "order", "ticket"] as const };
