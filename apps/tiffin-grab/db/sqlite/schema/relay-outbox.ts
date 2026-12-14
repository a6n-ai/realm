import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { baseColumns } from "../columns";
import { sql } from "drizzle-orm";

import { users } from "./auth";
import { appEvent } from "./wallet";

// Email waiting to be handed to Relay. Written in the business transaction, forwarded after commit (lib/relay/forward.ts).
export const relayOutbox = sqliteTable("relay_outbox", {
  ...baseColumns("rob"),
  updatedAt: integer("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdate(() => Date.now()),
  // Dedupe key plus ":email". Relay dedupes on it, so a retry after a lost reply cannot send twice.
  idempotencyKey: text("idempotency_key").notNull().unique(),
  event: appEvent("event"),
  recipientId: text("recipient_id").references(() => users.id),
  recipientEmail: text("recipient_email").notNull(),
  stream: text("stream").notNull(),
  // Render input: { event, locale, vars, title, body, href }. Rendered at forward time, not enqueue time.
  payload: text("payload", { mode: "json" }).notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: integer("next_attempt_at").notNull(),
  lastError: text("last_error"),
  relayMessageId: text("relay_message_id"),
  sentAt: integer("sent_at"),
}, (t) => [
  index("relay_outbox_due_idx").on(t.nextAttemptAt).where(sql`${t.status} = 'pending'`),
  index("relay_outbox_key_prefix_idx").on(t.idempotencyKey.op("text_pattern_ops")),
  index("relay_outbox_recipient_idx").on(t.recipientId, t.createdAt),
  // Latest send of an event to an address (invite and reminder state on the Customers and Payments lists), once per row.
  index("relay_outbox_recipient_event_idx").on(t.recipientEmail, t.event, t.createdAt.desc()),
]);
