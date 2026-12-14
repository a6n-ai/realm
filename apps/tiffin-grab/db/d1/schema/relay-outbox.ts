import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";

import { usersDef } from "./auth";
import { appEvent } from "./wallet";



export const relayOutboxDef = defineTable(
  "relay_outbox",
  {
    ...c.base("rob"),
    publicId: c.alias("public_id", "id"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    idempotencyKey: c.string("idempotency_key", 255).notNull(),
    event: c.string("event", 64).$type<(typeof appEvent.enumValues)[number]>(),
    recipientId: c.ref("recipient_id").references(() => usersDef.columns.id),
    recipientEmail: c.string("recipient_email", 255).notNull(),
    stream: c.text("stream").notNull(),
    payload: c.json("payload").notNull(),
    status: c.text("status").notNull().default("pending"),
    attempts: c.int("attempts").notNull().default(0),
    nextAttemptAt: c.time("next_attempt_at").notNull(),
    lastError: c.text("last_error"),
    relayMessageId: c.text("relay_message_id"),
    sentAt: c.time("sent_at"),
  },
  (t) => [
    index("relay_outbox_due_idx").on(t.nextAttemptAt).where((t) => sql`${t.status} = 'pending'`),
    index("relay_outbox_key_prefix_idx").on(t.idempotencyKey),
    index("relay_outbox_recipient_idx").on(t.recipientId, t.createdAt),
    index("relay_outbox_recipient_event_idx").on(t.recipientEmail, t.event, t.createdAt),
    check("relay_outbox_event_enum", (t) => oneOf(t.event, appEvent.enumValues)),
    unique("relay_outbox_idempotencyKey_uq").on(t.idempotencyKey),
  ],
);
