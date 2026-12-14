import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";





export const auditLogDef = defineTable(
  "audit_log",
  {
    ...c.base("aud"),
    publicId: c.alias("public_id", "id"),
    entity: c.text("entity").notNull(),
    entityPublicId: c.text("entity_public_id").notNull(),
    operation: c.string("operation", 64).$type<(typeof auditOperation.enumValues)[number]>().notNull(),
    changes: c.json("changes"),
  },
  (t) => [
    check("audit_log_operation_enum", (t) => oneOf(t.operation, auditOperation.enumValues)),
  ],
);

export const auditOperation = { enumValues: [
  "create", "update", "delete", "read", "login", "logout", "login_failed",
] as const };
