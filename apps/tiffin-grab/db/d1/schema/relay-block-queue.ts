import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";





export const relayBlockQueueDef = defineTable(
  "relay_block_queue",
  {
    id: c.id("rel"),
    email: c.text("email").notNull(),
    reason: c.text("reason").notNull(),
    stream: c.text("stream"),
    source: c.text("source"),
    campaignRef: c.text("campaign_ref"),
    campaignName: c.text("campaign_name"),
    createdAt: c.time("created_at").notNull(),
  },
);
