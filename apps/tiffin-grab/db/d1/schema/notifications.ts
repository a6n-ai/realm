import { c, check, defineTable, index, oneOf, unique } from "@foundry/database/factory";
import { sql } from "drizzle-orm";

import { locale, usersDef } from "./auth";
import { appEvent } from "./wallet";

export const notificationChannel = { enumValues: ["email", "in_app", "sms", "whatsapp"] as const };
export const outboxStatus = { enumValues: ["pending", "processing", "sent", "failed"] as const };
export const messageKind = { enumValues: ["transactional", "marketing"] as const };
export const suppressionScope = { enumValues: ["all", "marketing"] as const };
export const campaignStatus = {
  enumValues: ["draft", "scheduled", "sending", "sent", "completed", "paused", "cancelled"] as const,
};
export const consentSource = {
  enumValues: ["purchase", "express_optin", "event_signup", "import_other"] as const,
};

export interface AudienceDef {
  segment?: {
    lastOrderAfter?: number;
    lastOrderBefore?: number;
    minOrderCount?: number;
    minTotalSpend?: number;
    requireVerifiedPhone?: boolean;
  };
  listIds?: string[];
}

// Upstream PG uses "cmp", which is already taken by custom_meal_pricing in menu.ts.
export const campaignDef = defineTable(
  "campaign",
  {
    ...c.updatable("cam"),
    publicId: c.alias("public_id", "id"),
    name: c.text("name").notNull(),
    channels: c.json<(typeof notificationChannel.enumValues)[number][]>("channels").notNull(),
    audience: c.json<AudienceDef>("audience").notNull(),
    status: c.string("status", 64).$type<(typeof campaignStatus.enumValues)[number]>().notNull().default("draft"),
    scheduledAt: c.time("scheduled_at"),
    sentAt: c.time("sent_at"),
    counts: c.json<Record<string, number>>("counts").notNull().default({}),
    systemKey: c.string("system_key", 255),
    brand: c.text("brand"),
  },
  (t) => [
    index("campaign_status_scheduled_idx").on(t.status, t.scheduledAt),
    unique("campaign_system_key_idx").on(t.systemKey),
    check("campaign_status_enum", (t) => oneOf(t.status, campaignStatus.enumValues)),
  ],
);

export const campaignContentDef = defineTable(
  "campaign_content",
  {
    ...c.updatable("cmc"),
    publicId: c.alias("public_id", "id"),
    campaignId: c.ref("campaign_id").notNull().references(() => campaignDef.columns.id),
    channel: c.string("channel", 64).$type<(typeof notificationChannel.enumValues)[number]>().notNull(),
    locale: c.string("locale", 64).$type<(typeof locale.enumValues)[number]>().notNull(),
    subject: c.text("subject").notNull(),
    body: c.text("body"),
    html: c.text("html"),
    text: c.text("text"),
    revision: c.int("revision").notNull().default(0),
    providerTemplateId: c.text("provider_template_id"),
    attachments: c
      .json<{ filename: string; url: string; contentType: string }[]>("attachments")
      .notNull()
      .default([]),
  },
  (t) => [
    unique("campaign_content_key_idx").on(t.campaignId, t.channel, t.locale),
    check("campaign_content_channel_enum", (t) => oneOf(t.channel, notificationChannel.enumValues)),
    check("campaign_content_locale_enum", (t) => oneOf(t.locale, locale.enumValues)),
  ],
);

export const contactListDef = defineTable(
  "contact_list",
  {
    ...c.updatable("ctl"),
    publicId: c.alias("public_id", "id"),
    name: c.text("name").notNull(),
    consentSource: c.string("consent_source", 64).$type<(typeof consentSource.enumValues)[number]>().notNull(),
    consentAt: c.time("consent_at").notNull(),
    consentNote: c.text("consent_note"),
    memberCount: c.int("member_count").notNull().default(0),
    segmentDef: c.json<Record<string, unknown>>("segment_def"),
  },
  (t) => [
    check("contact_list_consent_source_enum", (t) => oneOf(t.consentSource, consentSource.enumValues)),
  ],
);

export const contactListMemberDef = defineTable(
  "contact_list_member",
  {
    ...c.base("clm"),
    publicId: c.alias("public_id", "id"),
    listId: c.ref("list_id").notNull().references(() => contactListDef.columns.id),
    email: c.string("email", 255),
    phone: c.string("phone", 255),
    name: c.text("name"),
    vars: c.json<Record<string, string>>("vars").notNull().default({}),
    unsubscribedAt: c.time("unsubscribed_at"),
  },
  (t) => [
    unique("contact_list_member_email_idx").on(t.listId, t.email),
    unique("contact_list_member_phone_idx").on(t.listId, t.phone),
  ],
);

export const notificationsDef = defineTable(
  "notifications",
  {
    ...c.base("ntf"),
    publicId: c.alias("public_id", "id"),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id),
    event: c.string("event", 64).$type<(typeof appEvent.enumValues)[number]>(),
    title: c.text("title").notNull(),
    body: c.text("body").notNull(),
    href: c.text("href"),
    readAt: c.time("read_at"),
  },
  (t) => [
    index("notifications_unread_idx").on(t.userId).where((t) => sql`${t.readAt} is null`),
    index("notifications_user_created_idx").on(t.userId, t.createdAt),
    check("notifications_event_enum", (t) => oneOf(t.event, appEvent.enumValues)),
  ],
);

export const notificationOutboxDef = defineTable(
  "notification_outbox",
  {
    ...c.updatable("nob"),
    publicId: c.alias("public_id", "id"),
    recipientId: c.ref("recipient_id").references(() => usersDef.columns.id),
    recipientEmail: c.string("recipient_email", 255),
    recipientPhone: c.string("recipient_phone", 255),
    channel: c.string("channel", 64).$type<(typeof notificationChannel.enumValues)[number]>().notNull(),
    kind: c.string("kind", 64).$type<(typeof messageKind.enumValues)[number]>().notNull().default("transactional"),
    event: c.string("event", 64).$type<(typeof appEvent.enumValues)[number]>(),
    campaignId: c.ref("campaign_id").references(() => campaignDef.columns.id),
    payload: c.json<Record<string, unknown>>("payload").notNull(),
    status: c.string("status", 64).$type<(typeof outboxStatus.enumValues)[number]>().notNull().default("pending"),
    attempts: c.int("attempts").notNull().default(0),
    nextAttemptAt: c.time("next_attempt_at").notNull().$defaultFn(() => Date.now()),
    lastError: c.text("last_error"),
    providerMessageId: c.string("provider_message_id", 255),
    deliveredAt: c.time("delivered_at"),
    openedAt: c.time("opened_at"),
    clickedAt: c.time("clicked_at"),
    bouncedAt: c.time("bounced_at"),
    complainedAt: c.time("complained_at"),
    delayedAt: c.time("delayed_at"),
    rejectedAt: c.time("rejected_at"),
    renderFailedAt: c.time("render_failed_at"),
    dedupeKey: c.string("dedupe_key", 255),
  },
  (t) => [
    index("notification_outbox_due_idx").on(t.kind, t.status, t.nextAttemptAt),
    index("notification_outbox_campaign_idx").on(t.campaignId, t.status),
    unique("notification_outbox_dedupe_idx").on(t.dedupeKey),
    index("notification_outbox_recipient_idx").on(t.recipientId),
    index("notification_outbox_pending_idx").on(t.nextAttemptAt).where((t) => sql`${t.status} = 'pending'`),
    index("notification_outbox_provider_message_idx").on(t.providerMessageId).where((t) => sql`${t.providerMessageId} is not null`),
    index("notification_outbox_dedupe_prefix_idx").on(t.dedupeKey),
    index("notification_outbox_created_idx").on(t.createdAt),
    index("notification_outbox_recipient_event_idx").on(t.recipientEmail, t.event, t.createdAt),
    check("notification_outbox_channel_enum", (t) => oneOf(t.channel, notificationChannel.enumValues)),
    check("notification_outbox_kind_enum", (t) => oneOf(t.kind, messageKind.enumValues)),
    check("notification_outbox_event_enum", (t) => oneOf(t.event, appEvent.enumValues)),
    check("notification_outbox_status_enum", (t) => oneOf(t.status, outboxStatus.enumValues)),
  ],
);

export const notificationPrefsDef = defineTable(
  "notification_prefs",
  {
    ...c.updatable("npr"),
    publicId: c.alias("public_id", "id"),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id),
    channel: c.string("channel", 64).$type<(typeof notificationChannel.enumValues)[number]>().notNull(),
    kind: c.string("kind", 64).$type<(typeof messageKind.enumValues)[number]>().notNull().default("transactional"),
    enabled: c.bool("enabled").notNull().default(true),
    consentSource: c.text("consent_source"),
    consentAt: c.time("consent_at"),
  },
  (t) => [
    unique("notification_prefs_user_channel_kind_idx").on(t.userId, t.channel, t.kind),
    check("notification_prefs_channel_enum", (t) => oneOf(t.channel, notificationChannel.enumValues)),
    check("notification_prefs_kind_enum", (t) => oneOf(t.kind, messageKind.enumValues)),
  ],
);

export const messageSuppressionDef = defineTable(
  "message_suppression",
  {
    ...c.base("msp"),
    publicId: c.alias("public_id", "id"),
    address: c.string("address", 255).notNull(),
    channel: c.string("channel", 64).$type<(typeof notificationChannel.enumValues)[number]>().notNull(),
    scope: c.string("scope", 64).$type<(typeof suppressionScope.enumValues)[number]>().notNull().default("all"),
    reason: c.text("reason").notNull(),
    source: c.text("source"),
    campaignId: c.ref("campaign_id").references(() => campaignDef.columns.id),
  },
  (t) => [
    unique("message_suppression_address_channel_scope_idx").on(t.address, t.channel, t.scope),
    check("message_suppression_channel_enum", (t) => oneOf(t.channel, notificationChannel.enumValues)),
    check("message_suppression_scope_enum", (t) => oneOf(t.scope, suppressionScope.enumValues)),
  ],
);

export const notificationTemplateDef = defineTable(
  "notification_template",
  {
    ...c.updatable("ntp"),
    publicId: c.alias("public_id", "id"),
    event: c.string("event", 64).$type<(typeof appEvent.enumValues)[number]>().notNull(),
    channel: c.string("channel", 64).$type<(typeof notificationChannel.enumValues)[number]>().notNull(),
    locale: c.string("locale", 64).$type<(typeof locale.enumValues)[number]>().notNull(),
    subject: c.text("subject").notNull(),
    body: c.text("body"),
    html: c.text("html"),
    text: c.text("text"),
    revision: c.int("revision").notNull().default(0),
    providerTemplateId: c.text("provider_template_id"),
    enabled: c.bool("enabled").notNull().default(true),
  },
  (t) => [
    unique("notification_template_key_idx").on(t.event, t.channel, t.locale),
    check("notification_template_event_enum", (t) => oneOf(t.event, appEvent.enumValues)),
    check("notification_template_channel_enum", (t) => oneOf(t.channel, notificationChannel.enumValues)),
    check("notification_template_locale_enum", (t) => oneOf(t.locale, locale.enumValues)),
  ],
);

export const phoneVerificationDef = defineTable(
  "phone_verification",
  {
    ...c.base("phv"),
    publicId: c.alias("public_id", "id"),
    phone: c.string("phone", 255).notNull(),
    codeHash: c.text("code_hash").notNull(),
    expiresAt: c.time("expires_at").notNull(),
    attempts: c.int("attempts").notNull().default(0),
    consumedAt: c.time("consumed_at"),
  },
  (t) => [
    index("phone_verification_phone_idx").on(t.phone, t.expiresAt),
  ],
);
