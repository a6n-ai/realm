import { check, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sqliteEnum } from "../enum";
import { baseColumns, updatableColumns } from "../columns";
import { sql } from "drizzle-orm";

import { users } from "./auth";
import { orders } from "./orders";
import { leadSources, leadSubsources } from "./lead-sources";
import { deliveryZones } from "./delivery";
import { organization } from "./organizations";
import { inquiryLostReason, renewalStatus, renewalStatusSource } from "./inquiry-enums";

export const inquiryStage = sqliteEnum("inquiry_stage", ["new", "contacted", "quoted", "follow_up", "converted", "lost"]);
export const inquiryActivityType = sqliteEnum("inquiry_activity_type", [
  "created", "note", "stage_change", "converted", "call", "whatsapp", "email",
  "quote_sent", "sample_sent", "payment_link_sent", "visit", "callback",
  // Same person reached out again (phone/email match on an open lead).
  "reinquiry",
  "renewal_started", "renewed", "reminder_sent", "reassigned", "merged",
  // Two different rows matched one contact; nothing was merged.
  "match_conflict",
]);
// Literal list: drizzle-kit loads this file, so it can't import from lib/. status-enum.test.ts keeps it in sync with SUB_STATUSES.
export const inquirySubStatus = sqliteEnum("inquiry_sub_status", [
  "no_response", "responded", "lost", "undeliverable", "future", "persistent",
  "expected", "pending_payment", "took_plan", "took_trial",
]);

export const inquiries = sqliteTable("inquiries", {
  ...updatableColumns("inq"),
  fullName: text("full_name"),
  phone: text("phone"),
  // Blank means "same as phone".
  whatsappPhone: text("whatsapp_phone"),
  email: text("email"),
  sourceId: text("source_id").notNull().references(() => leadSources.id),
  subSourceId: text("sub_source_id").references(() => leadSubsources.id),
  stage: inquiryStage("stage").notNull().default("new"),
  subStatus: inquirySubStatus("sub_status"),
  nextFollowUpAt: integer("next_follow_up_at"),
  // set null: a hard-deleted user (tests; prod only soft-deletes) must not block on the leads they owned.
  currentOwner: text("current_owner").references(() => users.id, { onDelete: "set null" }),
  customerId: text("customer_id").references(() => users.id, { onDelete: "set null" }),
  // The order of the open round: null = first sale; set = renewal of that order.
  currentOrderId: text("current_order_id").references(() => orders.id, { onDelete: "set null" }),
  renewalStatus: renewalStatus("renewal_status"),
  renewalStatusSetAt: integer("renewal_status_set_at"),
  renewalStatusSource: renewalStatusSource("renewal_status_source"),
  renewalFollowUpAt: integer("renewal_follow_up_at"),
  renewalLostReason: inquiryLostReason("renewal_lost_reason"),
  planInterest: text("plan_interest"),
  mealSizeInterest: text("meal_size_interest"),
  personsInterest: integer("persons_interest"),
  frequencyKeyInterest: text("frequency_key_interest"),
  eatingDaysInterest: text("eating_days_interest", { mode: "json" }).$type<string[]>(),
  postalCode: text("postal_code"),
  zoneId: text("zone_id").references(() => deliveryZones.id),
  preferredStart: text("preferred_start"),
  quotedPrice: text("quoted_price"),
  lostReason: inquiryLostReason("lost_reason"),
  notes: text("notes"),
  // Set only when fullName was generated ("Lead <n>"); see lib/inquiries/quick-add.ts.
  leadNumber: integer("lead_number"),
  /**
   * Meta Instant Forms lead id (15–17 digits). Required for CRM → Qualified Leads
   * Conversions API matching. Set by leadgen webhook ingest or staff paste.
   */
  metaLeadId: text("meta_lead_id"),
  organizationId: text("organization_id").references(() => organization.id),
}, (t) => [
  index("inquiries_owner_idx").on(t.currentOwner),
  uniqueIndex("inquiries_meta_lead_id_unique").on(t.metaLeadId).where(sql`${t.metaLeadId} is not null`),
  uniqueIndex("inquiries_org_lead_number_unique")
    .on(sql`coalesce(${t.organizationId}, '')`, t.leadNumber)
    .where(sql`${t.leadNumber} is not null`),
  // One row per person, any stage: the DB-level half of findMatch's dedup, closing the
  // read-then-write race. Repeat contacts become `reinquiry` activities on that row.
  // These also serve the lower(...) lookups, so no separate plain indexes.
  uniqueIndex("inquiries_phone_unique").on(sql`lower(${t.phone})`).where(sql`${t.phone} is not null`),
  uniqueIndex("inquiries_email_unique").on(sql`lower(${t.email})`).where(sql`${t.email} is not null`),
  uniqueIndex("inquiries_whatsapp_unique").on(sql`lower(${t.whatsappPhone})`).where(sql`${t.whatsappPhone} is not null`),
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
  check("inquiries_name_or_phone", sql`coalesce(nullif(trim(${t.fullName}), ''), nullif(trim(${t.phone}), '')) is not null`),
]);

export const inquiryActivities = sqliteTable("inquiry_activities", {
  ...baseColumns("iac"),
  inquiryId: text("inquiry_id").notNull().references(() => inquiries.id, { onDelete: "cascade" }),
  type: inquiryActivityType("type").notNull(),
  note: text("note"),
  outcome: text("outcome"),
  amount: integer("amount"),   // minor units; currency resolved via app_id -> app.currency
  nextFollowUpAt: integer("next_follow_up_at"),
  fromStage: inquiryStage("from_stage"),
  toStage: inquiryStage("to_stage"),
  fromSubStatus: inquirySubStatus("from_sub_status"),
  toSubStatus: inquirySubStatus("to_sub_status"),
  // The round this activity belongs to (null = first sale).
  orderId: text("order_id").references(() => orders.id, { onDelete: "set null" }),
  lostReason: inquiryLostReason("lost_reason"),
  details: text("details", { mode: "json" }),
  organizationId: text("organization_id").references(() => organization.id),
}, (t) => [
  // Pipeline list runs a per-row "latest activity" correlated subquery
  // (inquiry_id = ? order by created_at desc limit 1) — index both columns.
  index("inquiry_activities_inquiry_created_idx").on(t.inquiryId, t.createdAt),
  index("inquiry_activities_organization_idx").on(t.organizationId),
  index("inquiry_activities_order_idx").on(t.orderId, t.createdAt),
]);
