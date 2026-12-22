import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";





export const auditLogDef = defineTable(
  "audit_log",
  {
    ...c.base("aud"),
    publicId: c.alias("public_id", "id"),
    entity: c.string("entity", 255).notNull(),
    entityPublicId: c.string("entity_public_id", 255).notNull(),
    operation: c.string("operation", 64).$type<(typeof auditOperation.enumValues)[number]>().notNull(),
    changes: c.json("changes"),
  },
  (t) => [
    index("audit_log_entity_idx").on(t.entity, t.entityPublicId, t.createdAt),
    check("audit_log_operation_enum", (t) => oneOf(t.operation, auditOperation.enumValues)),
  ],
);

export const auditOperation = { enumValues: [
  "create", "update", "delete", "read", "login", "logout", "login_failed",
] as const };
