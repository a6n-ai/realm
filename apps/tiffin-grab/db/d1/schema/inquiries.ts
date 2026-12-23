import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";

import { leadSourcesDef, leadSubsourcesDef } from "./lead-sources";
import { usersDef } from "./auth";
import { ordersDef } from "./orders";
import { deliveryZonesDef } from "./shared";
import { organizationDef } from "./organizations";
import { renewalStatus, renewalStatusSource, inquiryLostReason } from "./inquiry-enums";



export const inquiriesDef = defineTable(
  "inquiries",
  {
    ...c.updatable("inq"),
    publicId: c.alias("public_id", "id"),
    fullName: c.text("full_name"),
    phone: c.text("phone"),
    whatsappPhone: c.text("whatsapp_phone"),
    email: c.text("email"),
    sourceId: c.ref("source_id").notNull().references(() => leadSourcesDef.columns.id),
    subSourceId: c.ref("sub_source_id").references(() => leadSubsourcesDef.columns.id),
    stage: c.string("stage", 64).$type<(typeof inquiryStage.enumValues)[number]>().notNull().default("new"),
    subStatus: c.string("sub_status", 64).$type<(typeof inquirySubStatus.enumValues)[number]>(),
    nextFollowUpAt: c.time("next_follow_up_at"),
    currentOwner: c.ref("current_owner").references(() => usersDef.columns.id, { onDelete: "set null" }),
    customerId: c.ref("customer_id").references(() => usersDef.columns.id, { onDelete: "set null" }),
    currentOrderId: c.ref("current_order_id").references(() => ordersDef.columns.id, { onDelete: "set null" }),
    renewalStatus: c.string("renewal_status", 64).$type<(typeof renewalStatus.enumValues)[number]>(),
    renewalStatusSetAt: c.time("renewal_status_set_at"),
    renewalStatusSource: c.string("renewal_status_source", 64).$type<(typeof renewalStatusSource.enumValues)[number]>(),
    renewalFollowUpAt: c.time("renewal_follow_up_at"),
    renewalLostReason: c.string("renewal_lost_reason", 64).$type<(typeof inquiryLostReason.enumValues)[number]>(),
    planInterest: c.text("plan_interest"),
    mealSizeInterest: c.text("meal_size_interest"),
    personsInterest: c.int("persons_interest"),
    frequencyKeyInterest: c.text("frequency_key_interest"),
    eatingDaysInterest: c.json<string[]>("eating_days_interest"),
    postalCode: c.text("postal_code"),
    zoneId: c.ref("zone_id").references(() => deliveryZonesDef.columns.id),
    preferredStart: c.string("preferred_start", 10),
    quotedPrice: c.decimal("quoted_price", 2),
    lostReason: c.string("lost_reason", 64).$type<(typeof inquiryLostReason.enumValues)[number]>(),
    notes: c.text("notes"),
    leadNumber: c.int("lead_number"),
    metaLeadId: c.string("meta_lead_id", 255),
    organizationId: c.string("organization_id", 255).references(() => organizationDef.columns.id),
  },
  (t) => [
    index("inquiries_public_id_idx").on(t.publicId),
    index("inquiries_owner_idx").on(t.currentOwner),
    unique("inquiries_meta_lead_id_unique").on(t.metaLeadId).where((t) => sql`${t.metaLeadId} is not null`),
    unique("inquiries_org_lead_number_unique")
    .on((t) => sql`case when ${t.organizationId} is null then '' else ${t.organizationId} end`, t.leadNumber)
    .where((t) => sql`${t.leadNumber} is not null`),
    unique("inquiries_phone_unique").on((t) => sql`lower(${t.phone})`).where((t) => sql`${t.phone} is not null`),
    unique("inquiries_email_unique").on((t) => sql`lower(${t.email})`).where((t) => sql`${t.email} is not null`),
    unique("inquiries_whatsapp_unique").on((t) => sql`lower(${t.whatsappPhone})`).where((t) => sql`${t.whatsappPhone} is not null`),
    index("inquiries_created_idx").on(t.createdAt),
    index("inquiries_organization_idx").on(t.organizationId),
    index("inquiries_stage_created_idx").on(t.stage, t.createdAt),
    index("inquiries_source_idx").on(t.sourceId),
    index("inquiries_sub_source_idx").on(t.subSourceId),
    index("inquiries_zone_idx").on(t.zoneId),
    index("inquiries_next_follow_up_idx").on(t.nextFollowUpAt),
    index("inquiries_customer_idx").on(t.customerId),
    index("inquiries_current_order_idx").on(t.currentOrderId),
    index("inquiries_renewal_follow_up_idx").on(t.renewalFollowUpAt),
    check("inquiries_name_or_phone", (t) => sql`coalesce(nullif(trim(${t.fullName}), ''), nullif(trim(${t.phone}), '')) is not null`),
    check("inquiries_stage_enum", (t) => oneOf(t.stage, inquiryStage.enumValues)),
    check("inquiries_subStatus_enum", (t) => oneOf(t.subStatus, inquirySubStatus.enumValues)),
    check("inquiries_renewalStatus_enum", (t) => oneOf(t.renewalStatus, renewalStatus.enumValues)),
    check("inquiries_renewalStatusSource_enum", (t) => oneOf(t.renewalStatusSource, renewalStatusSource.enumValues)),
    check("inquiries_renewalLostReason_enum", (t) => oneOf(t.renewalLostReason, inquiryLostReason.enumValues)),
    check("inquiries_lostReason_enum", (t) => oneOf(t.lostReason, inquiryLostReason.enumValues)),
  ],
);

export const inquiryActivitiesDef = defineTable(
  "inquiry_activities",
  {
    ...c.base("iac"),
    publicId: c.alias("public_id", "id"),
    inquiryId: c.ref("inquiry_id").notNull().references(() => inquiriesDef.columns.id, { onDelete: "cascade" }),
    type: c.string("type", 64).$type<(typeof inquiryActivityType.enumValues)[number]>().notNull(),
    note: c.text("note"),
    outcome: c.text("outcome"),
    amount: c.int("amount"),
    // minor units; currency resolved via app_id -> app.currency
  nextFollowUpAt: c.time("next_follow_up_at"),
    fromStage: c.string("from_stage", 64).$type<(typeof inquiryStage.enumValues)[number]>(),
    toStage: c.string("to_stage", 64).$type<(typeof inquiryStage.enumValues)[number]>(),
    fromSubStatus: c.string("from_sub_status", 64).$type<(typeof inquirySubStatus.enumValues)[number]>(),
    toSubStatus: c.string("to_sub_status", 64).$type<(typeof inquirySubStatus.enumValues)[number]>(),
    orderId: c.ref("order_id").references(() => ordersDef.columns.id, { onDelete: "set null" }),
    lostReason: c.string("lost_reason", 64).$type<(typeof inquiryLostReason.enumValues)[number]>(),
    details: c.json("details"),
    organizationId: c.string("organization_id", 255).references(() => organizationDef.columns.id),
  },
  (t) => [
    index("inquiry_activities_inquiry_created_idx").on(t.inquiryId, t.createdAt),
    index("inquiry_activities_organization_idx").on(t.organizationId),
    index("inquiry_activities_order_idx").on(t.orderId, t.createdAt),
    check("inquiry_activities_type_enum", (t) => oneOf(t.type, inquiryActivityType.enumValues)),
    check("inquiry_activities_fromStage_enum", (t) => oneOf(t.fromStage, inquiryStage.enumValues)),
    check("inquiry_activities_toStage_enum", (t) => oneOf(t.toStage, inquiryStage.enumValues)),
    check("inquiry_activities_fromSubStatus_enum", (t) => oneOf(t.fromSubStatus, inquirySubStatus.enumValues)),
    check("inquiry_activities_toSubStatus_enum", (t) => oneOf(t.toSubStatus, inquirySubStatus.enumValues)),
    check("inquiry_activities_lostReason_enum", (t) => oneOf(t.lostReason, inquiryLostReason.enumValues)),
  ],
);

export const inquiryStage = { enumValues: ["new", "contacted", "quoted", "follow_up", "converted", "lost"] as const };
export const inquiryActivityType = { enumValues: [
  "created", "note", "stage_change", "converted", "call", "whatsapp", "email",
  "quote_sent", "sample_sent", "payment_link_sent", "visit", "callback",
  // Same person reached out again (phone/email match on an open lead).
  "reinquiry",
  "renewal_started", "renewed", "reminder_sent", "reassigned", "merged",
  // Two different rows matched one contact; nothing was merged.
  "match_conflict",
] as const };
export const inquirySubStatus = { enumValues: [
  "no_response", "responded", "lost", "undeliverable", "future", "persistent",
  "expected", "pending_payment", "took_plan", "took_trial",
] as const };
