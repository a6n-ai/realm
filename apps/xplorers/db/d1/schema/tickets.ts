import { c, check, defineTable, index, oneOf } from "@foundry/database/factory";
import { currentAppId } from "./current-app-id";
import { usersDef } from "./auth";
import { organizationDef } from "./organizations";
import { bookingsDef } from "./studio";

export const ticketStatus = { enumValues: [
  "open",
  "in_progress",
  "waiting_on_customer",
  "resolved",
  "closed",
] } as const;
export const ticketCategory = { enumValues: [
  "booking",
  "billing",
  "account_website",
  "feedback",
  "general",
] } as const;
export const ticketPriority = { enumValues: ["low", "normal", "high", "urgent"] } as const;
export const ticketMessageAuthor = { enumValues: ["customer", "staff", "system"] } as const;
export type Attachment = { path: string; thumbUrl: string; name: string };

export const ticketMessagesDef = defineTable(
  "ticket_messages",
  {
    id: c.id("tms"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    ticketId: c.ref("ticket_id").notNull().references(() => ticketsDef.columns.id, { onDelete: "cascade" }),
    authorId: c.ref("author_id").notNull().references(() => usersDef.columns.id),
    authorType: c.string("author_type", 64).$type<"customer" | "staff" | "system">().notNull(),
    body: c.text("body").notNull(),
    attachments: c.json<Attachment[]>("attachments"),
    organizationId: c.ref("organization_id").references(() => organizationDef.columns.id),
  },
  (d) => [
    check("ticket_messages_author_type_enum", (t) => oneOf(t.authorType, ["customer","staff","system"])),
    index("ticket_messages_ticket_created_idx").on(d.ticketId, d.createdAt),
    index("ticket_messages_organization_idx").on(d.organizationId),
    index("ticket_messages_author_idx").on(d.authorId),
  ],
);

export const ticketsDef = defineTable(
  "tickets",
  {
    id: c.id("tkt"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    raisedBy: c.ref("raised_by").notNull().references(() => usersDef.columns.id),
    subject: c.text("subject").notNull(),
    category: c.string("category", 64).$type<"booking" | "billing" | "account_website" | "feedback" | "general">().notNull(),
    subcategory: c.text("subcategory"),
    status: c.string("status", 64).$type<"open" | "in_progress" | "waiting_on_customer" | "resolved" | "closed">().notNull().default("open"),
    priority: c.string("priority", 64).$type<"low" | "normal" | "high" | "urgent">().notNull().default("normal"),
    currentOwner: c.ref("current_owner").references(() => usersDef.columns.id),
    bookingId: c.ref("booking_id").references(() => bookingsDef.columns.id),
    closedAt: c.time("closed_at"),
    organizationId: c.ref("organization_id").references(() => organizationDef.columns.id),
  },
  (d) => [
    check("tickets_category_enum", (t) => oneOf(t.category, ["booking","billing","account_website","feedback","general"])),
    check("tickets_status_enum", (t) => oneOf(t.status, ["open","in_progress","waiting_on_customer","resolved","closed"])),
    check("tickets_priority_enum", (t) => oneOf(t.priority, ["low","normal","high","urgent"])),
    index("tickets_raised_by_idx").on(d.raisedBy),
    index("tickets_owner_idx").on(d.currentOwner),
    index("tickets_status_idx").on(d.status),
    index("tickets_created_idx").on(d.createdAt),
    index("tickets_organization_idx").on(d.organizationId),
    index("tickets_booking_idx").on(d.bookingId),
  ],
);
