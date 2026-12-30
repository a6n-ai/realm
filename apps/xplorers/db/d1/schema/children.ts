import { c, defineTable, index } from "@foundry/database/factory";
import { currentAppId } from "./current-app-id";
import { usersDef } from "./auth";



export const childrenDef = defineTable(
  "children",
  {
    id: c.id("chd"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id),
    name: c.text("name").notNull(),
    dateOfBirth: c.string("date_of_birth", 10).notNull(),
  },
  (d) => [
    index("children_user_idx").on(d.userId),
  ],
);
