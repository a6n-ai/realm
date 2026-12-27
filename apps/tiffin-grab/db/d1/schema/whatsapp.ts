import { c, check, defineTable, index, unique, oneOf } from "@foundry/database/factory";

import { usersDef } from "./auth";

export const whatsappWaitingFor = { enumValues: ["email", "code"] as const };
export const whatsappMessageStatus = { enumValues: ["received", "applying", "applied", "done"] as const };

/** The menu is open for this WhatsApp user until `openUntil`. `openedAt` and `closedAt` are Meta's times of the messages that did it. */
export const whatsappSessionsDef = defineTable(
  "whatsapp_sessions",
  {
    ...c.base("wss"),
    waUserId: c.string("wa_user_id", 255).notNull(),
    openUntil: c.time("open_until").notNull(),
    openedAt: c.time("opened_at").notNull(),
    closedAt: c.time("closed_at"),
  },
  (t) => [
    unique("whatsapp_sessions_wa_user_uq").on(t.waUserId),
  ],
);

export const whatsappLinksDef = defineTable(
  "whatsapp_links",
  {
    ...c.base("wsl"),
    waUserId: c.string("wa_user_id", 255).notNull(),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id, { onDelete: "cascade" }),
    phone: c.string("phone", 32),
    /** The plan the customer chose to manage. */
    orderId: c.ref("order_id"),
  },
  (t) => [
    unique("whatsapp_links_wa_user_uq").on(t.waUserId),
    unique("whatsapp_links_user_uq").on(t.userId),
  ],
);

/** A sign-in in progress. */
export const whatsappCodesDef = defineTable(
  "whatsapp_codes",
  {
    ...c.base("wsc"),
    waUserId: c.string("wa_user_id", 255).notNull(),
    userId: c.ref("user_id"),
    codeHash: c.text("code_hash"),
    attempts: c.int("attempts").notNull().default(0),
    waitingFor: c.string("waiting_for", 16).$type<(typeof whatsappWaitingFor.enumValues)[number]>().notNull(),
    expiresAt: c.time("expires_at").notNull(),
  },
  (t) => [
    unique("whatsapp_codes_wa_user_uq").on(t.waUserId),
    check("whatsapp_codes_waitingFor_enum", (t) => oneOf(t.waitingFor, whatsappWaitingFor.enumValues)),
  ],
);

/** One row per incoming message, so a redelivered webhook is handled once. */
export const whatsappMessagesDef = defineTable(
  "whatsapp_messages",
  {
    ...c.base("wsm"),
    messageId: c.string("message_id", 255).notNull(),
    waUserId: c.string("wa_user_id", 255).notNull(),
    kind: c.string("kind", 32).notNull(),
    status: c.string("status", 16).$type<(typeof whatsappMessageStatus.enumValues)[number]>().notNull(),
    /** Our reply until it is sent, then cleared so no plan details stay stored. */
    reply: c.json("reply"),
    /** Meta's id for our reply. */
    sentId: c.string("sent_id", 255),
    receivedAt: c.time("received_at").notNull(),
  },
  (t) => [
    unique("whatsapp_messages_message_uq").on(t.messageId),
    index("whatsapp_messages_sent_idx").on(t.sentId),
    index("whatsapp_messages_wa_user_received_idx").on(t.waUserId, t.receivedAt),
    check("whatsapp_messages_status_enum", (t) => oneOf(t.status, whatsappMessageStatus.enumValues)),
  ],
);
