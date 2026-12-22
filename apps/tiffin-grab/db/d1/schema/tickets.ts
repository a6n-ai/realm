import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";
import { TICKET_PRIORITIES, TICKET_STATUSES } from "../../schema/enums";
import { usersDef } from "./auth";
import { ordersDef } from "./orders";
import { organizationDef } from "./organizations";

export type Attachment = { path: string; thumbPath?: string; thumbUrl?: string; name: string };

export const ticketsDef = defineTable(
  "tickets",
  {
    ...c.updatable("tkt"),
    publicId: c.alias("public_id", "id"),
    raisedBy: c.ref("raised_by").notNull().references(() => usersDef.columns.id),
    subject: c.text("subject").notNull(),
    category: c.string("category", 64).$type<(typeof ticketCategory.enumValues)[number]>().notNull(),
    subcategory: c.text("subcategory"),
    status: c.string("status", 64).$type<(typeof ticketStatus.enumValues)[number]>().notNull().default("open"),
    priority: c.string("priority", 64).$type<(typeof ticketPriority.enumValues)[number]>().notNull().default("normal"),
    currentOwner: c.ref("current_owner").references(() => usersDef.columns.id),
    orderId: c.ref("order_id").references(() => ordersDef.columns.id),
    closedAt: c.time("closed_at"),
    rating: c.int("rating"),
    ratingNote: c.text("rating_note"),
    ratedAt: c.time("rated_at"),
    organizationId: c.string("organization_id", 255).references(() => organizationDef.columns.id),
  },
  (t) => [
    index("tickets_public_id_idx").on(t.publicId),
    index("tickets_raised_by_idx").on(t.raisedBy),
    index("tickets_owner_idx").on(t.currentOwner),
    index("tickets_status_idx").on(t.status),
    index("tickets_created_idx").on(t.createdAt),
    index("tickets_organization_idx").on(t.organizationId),
    index("tickets_order_idx").on(t.orderId),
    check("tickets_rating_range", (t) => sql`${t.rating} is null or ${t.rating} between 1 and 5`),
    check("tickets_category_enum", (t) => oneOf(t.category, ticketCategory.enumValues)),
    check("tickets_status_enum", (t) => oneOf(t.status, ticketStatus.enumValues)),
    check("tickets_priority_enum", (t) => oneOf(t.priority, ticketPriority.enumValues)),
  ],
);

export const ticketMessagesDef = defineTable(
  "ticket_messages",
  {
    ...c.base("tms"),
    publicId: c.alias("public_id", "id"),
    ticketId: c.ref("ticket_id").notNull().references(() => ticketsDef.columns.id, { onDelete: "cascade" }),
    authorId: c.ref("author_id").notNull().references(() => usersDef.columns.id),
    authorType: c.string("author_type", 64).$type<(typeof ticketMessageAuthor.enumValues)[number]>().notNull(),
    body: c.text("body").notNull(),
    attachments: c.json<Attachment[]>("attachments"),
    organizationId: c.string("organization_id", 255).references(() => organizationDef.columns.id),
  },
  (t) => [
    index("ticket_messages_ticket_created_idx").on(t.ticketId, t.createdAt),
    index("ticket_messages_organization_idx").on(t.organizationId),
    index("ticket_messages_author_idx").on(t.authorId),
    check("ticket_messages_authorType_enum", (t) => oneOf(t.authorType, ticketMessageAuthor.enumValues)),
  ],
);

export const ticketStatus = { enumValues: TICKET_STATUSES };
export const ticketCategory = { enumValues: [
  "order", "billing", "catering", "general",
  "food_meal", "delivery", "plan_subscription", "packaging", "account_website", "feedback",
] as const };
export const ticketPriority = { enumValues: TICKET_PRIORITIES };
export const ticketMessageAuthor = { enumValues: ["customer", "staff", "system"] as const };
