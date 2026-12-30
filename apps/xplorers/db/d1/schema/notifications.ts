import { sql } from "drizzle-orm";
import { c, check, defineTable, index, oneOf, unique } from "@foundry/database/factory";
import { currentAppId } from "./current-app-id";
import { usersDef } from "./auth";

/** Merged bag — campaign + notification tables for drizzle and @relay/engine callers. */

export const campaignDef = defineTable(
  "campaign",
  {
    id: c.id("cmp"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    name: c.text("name").notNull(),
    channels: c.json<string[]>("channels").notNull(),
    audience: c.json<unknown>("audience").notNull(),
    status: c.string("status", 64).$type<"draft" | "scheduled" | "sending" | "sent" | "completed" | "paused" | "cancelled">().notNull().default("draft"),
    scheduledAt: c.time("scheduled_at"),
    sentAt: c.time("sent_at"),
    counts: c.json<unknown>("counts").notNull().$defaultFn(() => ({})),
    systemKey: c.string("system_key"),
  },
  (d) => [
    check("campaign_status_enum", (t) => oneOf(t.status, ["draft","scheduled","sending","sent","completed","paused","cancelled"])),
    index("campaign_status_scheduled_idx").on(d.status, d.scheduledAt),
    unique("campaign_system_key_idx").on(d.systemKey),
  ],
);

export const campaignContentDef = defineTable(
  "campaign_content",
  {
    id: c.id("cmc"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    campaignId: c.ref("campaign_id").notNull().references(() => campaignDef.columns.id),
    channel: c.string("channel", 64).$type<"email" | "in_app" | "sms" | "whatsapp">().notNull(),
    locale: c.string("locale", 64).$type<"en" | "fr">().notNull(),
    subject: c.text("subject").notNull(),
    body: c.text("body"),
    html: c.text("html"),
    text: c.text("text"),
    revision: c.int("revision").notNull().default(0),
    providerTemplateId: c.text("provider_template_id"),
    attachments: c.json<unknown>("attachments").notNull().$defaultFn(() => ([])),
  },
  (d) => [
    check("campaign_content_channel_enum", (t) => oneOf(t.channel, ["email","in_app","sms","whatsapp"])),
    check("campaign_content_locale_enum", (t) => oneOf(t.locale, ["en","fr"])),
    unique("campaign_content_key_idx").on(d.campaignId, d.channel, d.locale),
  ],
);

export const contactListDef = defineTable(
  "contact_list",
  {
    id: c.id("ctl"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    name: c.text("name").notNull(),
    consentSource: c.string("consent_source", 64).$type<"purchase" | "express_optin" | "event_signup" | "import_other">().notNull(),
    consentAt: c.time("consent_at").notNull(),
    consentNote: c.text("consent_note"),
    memberCount: c.int("member_count").notNull().default(0),
    segmentDef: c.json<unknown>("segment_def"),
  },
  (d) => [
    check("contact_list_consent_source_enum", (t) => oneOf(t.consentSource, ["purchase","express_optin","event_signup","import_other"])),
  ],
);

export const contactListMemberDef = defineTable(
  "contact_list_member",
  {
    id: c.id("clm"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    listId: c.ref("list_id").notNull().references(() => contactListDef.columns.id),
    email: c.string("email"),
    phone: c.string("phone"),
    name: c.text("name"),
    vars: c.json<unknown>("vars").notNull().$defaultFn(() => ({})),
    unsubscribedAt: c.time("unsubscribed_at"),
  },
  (d) => [
    unique("contact_list_member_email_idx").on(d.listId, d.email),
    unique("contact_list_member_phone_idx").on(d.listId, d.phone),
  ],
);

export const messageSuppressionDef = defineTable(
  "message_suppression",
  {
    id: c.id("msp"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    address: c.string("address").notNull(),
    channel: c.string("channel", 64).$type<"email" | "in_app" | "sms" | "whatsapp">().notNull(),
    scope: c.string("scope", 64).$type<"all" | "marketing">().notNull().default("all"),
    reason: c.text("reason").notNull(),
    source: c.text("source"),
    campaignId: c.ref("campaign_id"),
  },
  (d) => [
    check("message_suppression_channel_enum", (t) => oneOf(t.channel, ["email","in_app","sms","whatsapp"])),
    check("message_suppression_scope_enum", (t) => oneOf(t.scope, ["all","marketing"])),
    unique("message_suppression_address_channel_scope_idx").on(d.address, d.channel, d.scope),
  ],
);

export const notificationOutboxDef = defineTable(
  "notification_outbox",
  {
    id: c.id("nob"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    recipientId: c.ref("recipient_id").references(() => usersDef.columns.id),
    recipientEmail: c.string("recipient_email"),
    recipientPhone: c.text("recipient_phone"),
    channel: c.string("channel", 64).$type<"email" | "in_app" | "sms" | "whatsapp">().notNull(),
    kind: c.string("kind", 64).$type<"transactional" | "marketing">().notNull().default("transactional"),
    event: c.string("event", 64).$type<"booking_paid" | "first_booking" | "birthday_booking" | "manual_adjustment" | "wallet_credited" | "ticket_created" | "ticket_reply" | "ticket_resolved" | "friend_request" | "friend_accepted" | "staff_invitation">(),
    campaignId: c.ref("campaign_id").references(() => campaignDef.columns.id),
    payload: c.json<unknown>("payload").notNull(),
    status: c.string("status", 64).$type<"pending" | "processing" | "sent" | "failed">().notNull().default("pending"),
    attempts: c.int("attempts").notNull().default(0),
    nextAttemptAt: c.time("next_attempt_at").notNull().$defaultFn(() => Date.now()),
    lastError: c.text("last_error"),
    providerMessageId: c.string("provider_message_id"),
    deliveredAt: c.time("delivered_at"),
    openedAt: c.time("opened_at"),
    clickedAt: c.time("clicked_at"),
    bouncedAt: c.time("bounced_at"),
    complainedAt: c.time("complained_at"),
    delayedAt: c.time("delayed_at"),
    rejectedAt: c.time("rejected_at"),
    renderFailedAt: c.time("render_failed_at"),
    dedupeKey: c.string("dedupe_key"),
  },
  (d) => [
    check("notification_outbox_channel_enum", (t) => oneOf(t.channel, ["email","in_app","sms","whatsapp"])),
    check("notification_outbox_kind_enum", (t) => oneOf(t.kind, ["transactional","marketing"])),
    check("notification_outbox_event_enum", (t) => oneOf(t.event, ["booking_paid","first_booking","birthday_booking","manual_adjustment","wallet_credited","ticket_created","ticket_reply","ticket_resolved","friend_request","friend_accepted","staff_invitation"])),
    check("notification_outbox_status_enum", (t) => oneOf(t.status, ["pending","processing","sent","failed"])),
    index("notification_outbox_due_idx").on(d.kind, d.status, d.nextAttemptAt),
    index("notification_outbox_campaign_idx").on(d.campaignId, d.status),
    unique("notification_outbox_dedupe_idx").on(d.dedupeKey),
    index("notification_outbox_recipient_idx").on(d.recipientId),
    index("notification_outbox_pending_idx").on(d.nextAttemptAt).where((t) => sql`${t.status} = 'pending'`),
    index("notification_outbox_provider_message_idx").on(d.providerMessageId).where((t) => sql`${t.providerMessageId} is not null`),
    index("notification_outbox_dedupe_prefix_idx").on(d.dedupeKey),
    index("notification_outbox_created_idx").on(d.createdAt),
    index("notification_outbox_recipient_event_idx").on(d.recipientEmail, d.event, d.createdAt),
  ],
);

export const notificationPrefsDef = defineTable(
  "notification_prefs",
  {
    id: c.id("npr"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id),
    channel: c.string("channel", 64).$type<"email" | "in_app" | "sms" | "whatsapp">().notNull(),
    kind: c.string("kind", 64).$type<"transactional" | "marketing">().notNull().default("transactional"),
    enabled: c.bool("enabled").notNull().default(true),
    consentSource: c.text("consent_source"),
    consentAt: c.time("consent_at"),
  },
  (d) => [
    check("notification_prefs_channel_enum", (t) => oneOf(t.channel, ["email","in_app","sms","whatsapp"])),
    check("notification_prefs_kind_enum", (t) => oneOf(t.kind, ["transactional","marketing"])),
    unique("notification_prefs_user_channel_kind_idx").on(d.userId, d.channel, d.kind),
  ],
);

export const notificationTemplateDef = defineTable(
  "notification_template",
  {
    id: c.id("ntp"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    event: c.string("event", 64).$type<"booking_paid" | "first_booking" | "birthday_booking" | "manual_adjustment" | "wallet_credited" | "ticket_created" | "ticket_reply" | "ticket_resolved" | "friend_request" | "friend_accepted" | "staff_invitation">().notNull(),
    channel: c.string("channel", 64).$type<"email" | "in_app" | "sms" | "whatsapp">().notNull(),
    locale: c.string("locale", 64).$type<"en" | "fr">().notNull(),
    subject: c.text("subject").notNull(),
    body: c.text("body"),
    html: c.text("html"),
    text: c.text("text"),
    revision: c.int("revision").notNull().default(0),
    providerTemplateId: c.text("provider_template_id"),
    enabled: c.bool("enabled").notNull().default(true),
  },
  (d) => [
    check("notification_template_event_enum", (t) => oneOf(t.event, ["booking_paid","first_booking","birthday_booking","manual_adjustment","wallet_credited","ticket_created","ticket_reply","ticket_resolved","friend_request","friend_accepted","staff_invitation"])),
    check("notification_template_channel_enum", (t) => oneOf(t.channel, ["email","in_app","sms","whatsapp"])),
    check("notification_template_locale_enum", (t) => oneOf(t.locale, ["en","fr"])),
    unique("notification_template_key_idx").on(d.event, d.channel, d.locale),
  ],
);

export const notificationsDef = defineTable(
  "notifications",
  {
    id: c.id("ntf"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id),
    event: c.string("event", 64).$type<"booking_paid" | "first_booking" | "birthday_booking" | "manual_adjustment" | "wallet_credited" | "ticket_created" | "ticket_reply" | "ticket_resolved" | "friend_request" | "friend_accepted" | "staff_invitation">(),
    title: c.text("title").notNull(),
    body: c.text("body").notNull(),
    href: c.text("href"),
    readAt: c.time("read_at"),
  },
  (d) => [
    check("notifications_event_enum", (t) => oneOf(t.event, ["booking_paid","first_booking","birthday_booking","manual_adjustment","wallet_credited","ticket_created","ticket_reply","ticket_resolved","friend_request","friend_accepted","staff_invitation"])),
    index("notifications_user_created_idx").on(d.userId, d.createdAt),
  ],
);

export const phoneVerificationDef = defineTable(
  "phone_verification",
  {
    id: c.id("phv"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    phone: c.string("phone").notNull(),
    codeHash: c.text("code_hash").notNull(),
    expiresAt: c.time("expires_at").notNull(),
    attempts: c.int("attempts").notNull().default(0),
    consumedAt: c.time("consumed_at"),
  },
  (d) => [
    index("phone_verification_phone_idx").on(d.phone, d.expiresAt),
  ],
);
