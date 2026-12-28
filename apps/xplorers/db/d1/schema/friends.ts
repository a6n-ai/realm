import { sql } from "drizzle-orm";
import { c, check, defineTable, index, unique } from "@foundry/database/factory";
import { currentAppId } from "./current-app-id";
import { usersDef } from "./auth";



export const friendshipsDef = defineTable(
  "friendships",
  {
    id: c.id("frn"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    requesterId: c.ref("requester_id").notNull().references(() => usersDef.columns.id),
    addresseeId: c.ref("addressee_id").notNull().references(() => usersDef.columns.id),
    status: c.string("status").notNull().default("pending"),
    acceptedAt: c.time("accepted_at"),
  },
  (d) => [
    // CASE, not min()/max(): drizzle-kit splits an index expression on its commas.
    unique("friendships_pair_idx").on((t) => sql`case when ${t.requesterId} < ${t.addresseeId} then ${t.requesterId} else ${t.addresseeId} end`, (t) => sql`case when ${t.requesterId} < ${t.addresseeId} then ${t.addresseeId} else ${t.requesterId} end`),
    index("friendships_addressee_idx").on(d.addresseeId, d.status),
    index("friendships_requester_idx").on(d.requesterId, d.status),
    check("friendships_not_self", (t) => sql`${t.requesterId} <> ${t.addresseeId}`),
  ],
);
