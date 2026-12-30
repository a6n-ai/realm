import { c, check, defineTable, oneOf } from "@foundry/database/factory";
import { currentAppId } from "./current-app-id";


export const auditOperation = { enumValues: [
  "create",
  "update",
  "delete",
  "read",
  "login",
  "logout",
  "login_failed",
] } as const;

export const auditLogDef = defineTable(
  "audit_log",
  {
    id: c.id("aud"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    entity: c.text("entity").notNull(),
    entityPublicId: c.text("entity_public_id").notNull(),
    operation: c.string("operation", 64).$type<"create" | "update" | "delete" | "read" | "login" | "logout" | "login_failed">().notNull(),
    changes: c.json<unknown>("changes"),
  },
  (d) => [
    check("audit_log_operation_enum", (t) => oneOf(t.operation, ["create","update","delete","read","login","logout","login_failed"])),
  ],
);
