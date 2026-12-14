import { bigserial, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";


// Block events waiting to reach Relay. Written in the same transaction as the local block, drained by pushBlocks.
export const relayBlockQueue = sqliteTable("relay_block_queue", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  email: text("email").notNull(),
  reason: text("reason").notNull(),
  stream: text("stream"),
  source: text("source"),
  campaignRef: text("campaign_ref"),
  campaignName: text("campaign_name"),
  createdAt: integer("created_at").notNull(),
});
