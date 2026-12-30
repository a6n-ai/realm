import { c, check, defineTable, index, oneOf, unique, type AnyCol } from "@foundry/database/factory";
import { currentAppId } from "./current-app-id";




export const fileSystemDef = defineTable(
  "files_file_system",
  {
    id: c.id("fsy"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    resourceType: c.string("resource_type", 64).$type<"static" | "secured">().notNull().default("static"),
    name: c.text("name").notNull(),
    fileType: c.string("file_type", 64).$type<"file" | "directory">().notNull().default("file"),
    size: c.time("size"),
    parentId: c.ref("parent_id").references((): AnyCol => fileSystemDef.columns.id, { onDelete: "cascade" }),
    path: c.string("path").notNull().default(""),
  },
  (d) => [
    check("files_file_system_resource_type_enum", (t) => oneOf(t.resourceType, ["static","secured"])),
    check("files_file_system_file_type_enum", (t) => oneOf(t.fileType, ["file","directory"])),
    index("idx_fs_rtype_ftype_parent").on(d.resourceType, d.fileType, d.parentId),
    index("idx_fs_rtype_ftype").on(d.resourceType, d.fileType),
    index("idx_fs_path").on(d.path),
    index("idx_fs_parent").on(d.parentId),
  ],
);

export const filesAccessPathDef = defineTable(
  "files_access_path",
  {
    id: c.id("fap"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    resourceType: c.string("resource_type", 64).$type<"static" | "secured">().notNull().default("static"),
    accessName: c.text("access_name"),
    writeAccess: c.bool("write_access").notNull().default(false),
    path: c.text("path").notNull().default(""),
    allowSubPathAccess: c.bool("allow_sub_path_access").notNull().default(true),
  },
  (d) => [
    check("files_access_path_resource_type_enum", (t) => oneOf(t.resourceType, ["static","secured"])),
  ],
);

export const filesSecuredAccessKeyDef = defineTable(
  "files_secured_access_key",
  {
    id: c.id("fsk"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    path: c.text("path").notNull(),
    accessKey: c.string("access_key").notNull(),
    accessTill: c.time("access_till").notNull(),
    accessLimit: c.time("access_limit"),
    accessedCount: c.time("accessed_count").notNull().default(0),
  },
  (d) => [
    unique("files_secured_access_key_access_key_unique").on(d.accessKey),
  ],
);
