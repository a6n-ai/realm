import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";

import { paymentsDef } from "./orders";



export const stripeEventsDef = defineTable(
  "stripe_events",
  {
    id: c.id("str"),
    eventId: c.string("event_id", 255).notNull(),
    type: c.text("type").notNull(),
    paymentId: c.ref("payment_id").references(() => paymentsDef.columns.id),
    payload: c.json("payload").notNull(),
    receivedAt: c.time("received_at").notNull(),
    processedAt: c.time("processed_at"),
    error: c.text("error"),
  },
  (t) => [
    index("stripe_events_received_idx").on(t.receivedAt),
    index("stripe_events_payment_idx").on(t.paymentId),
    unique("stripe_events_eventId_pk").on(t.eventId),
  ],
);
