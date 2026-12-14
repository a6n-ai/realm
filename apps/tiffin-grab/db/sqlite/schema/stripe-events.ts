import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { payments } from "./orders";

// Dedupe inbox + audit trail for Stripe webhooks; feeds Payments → Provider logs.
export const stripeEvents = sqliteTable("stripe_events", {
  eventId: text("event_id").primaryKey(),
  type: text("type").notNull(),
  paymentId: text("payment_id").references(() => payments.id),
  payload: text("payload", { mode: "json" }).notNull(),
  receivedAt: integer("received_at").notNull(),
  processedAt: integer("processed_at"),
  error: text("error"),
}, (t) => [index("stripe_events_received_idx").on(t.receivedAt), index("stripe_events_payment_idx").on(t.paymentId)]);
