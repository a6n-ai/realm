import { makePublicId } from "@foundry/database";
import { sql } from "drizzle-orm";
import { integer, text } from "drizzle-orm/sqlite-core";

// D1 port: ids are nanoid text (same shape as Relay and Gharka). `publicId` stays readable as a virtual alias of `id`
// so the 400+ call sites keep compiling; rewrite them to `id` and drop the alias after cutover.
export function baseColumns(prefix: string) {
  return {
    id: text("id").primaryKey().$defaultFn(makePublicId(prefix)),
    publicId: text("public_id").generatedAlwaysAs(sql`id`, { mode: "virtual" }),
    createdAt: integer("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: text("created_by"),
  };
}

export function updatableColumns(prefix: string) {
  return {
    ...baseColumns(prefix),
    updatedAt: integer("updated_at")
      .notNull()
      .$defaultFn(() => Date.now())
      .$onUpdate(() => Date.now()),
    updatedBy: text("updated_by"),
  };
}
