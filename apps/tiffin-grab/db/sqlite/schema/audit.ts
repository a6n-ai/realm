import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import { sqliteEnum } from "../enum";
import { baseColumns } from "../columns";


export const auditOperation = sqliteEnum("audit_operation", [
  "create", "update", "delete", "read", "login", "logout", "login_failed",
]);

export const auditLog = sqliteTable("audit_log", {
  ...baseColumns("aud"),
  entity: text("entity").notNull(),
  entityPublicId: text("entity_public_id").notNull(),
  operation: auditOperation("operation").notNull(),
  changes: text("changes", { mode: "json" }),
});
