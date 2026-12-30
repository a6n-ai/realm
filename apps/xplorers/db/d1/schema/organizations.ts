import { sql } from "drizzle-orm";
import { c, check, defineTable, index, oneOf, unique, type AnyCol } from "@foundry/database/factory";
import { usersDef } from "./auth";

export const invitationStatus = { enumValues: ["pending", "accepted", "rejected", "canceled"] } as const;

export const invitationDef = defineTable(
  "invitation",
  {
    id: c.id("inv"),
    organizationId: c.ref("organization_id").notNull().references(() => organizationDef.columns.id, { onDelete: "cascade" }),
    email: c.string("email").notNull(),
    role: c.text("role"),
    status: c.string("status", 64).$type<"pending" | "accepted" | "rejected" | "canceled">().notNull().default("pending"),
    expiresAt: c.timestamp("expires_at").notNull(),
    inviterId: c.ref("inviter_id").notNull().references(() => usersDef.columns.id),
    createdAt: c.timestamp("created_at").notNull().$defaultFn(() => new Date()),
  },
  (d) => [
    check("invitation_status_enum", (t) => oneOf(t.status, ["pending","accepted","rejected","canceled"])),
    index("invitation_org_idx").on(d.organizationId),
    index("invitation_email_idx").on(d.email),
  ],
);

export const memberDef = defineTable(
  "member",
  {
    id: c.id("mem"),
    organizationId: c.ref("organization_id").notNull().references(() => organizationDef.columns.id, { onDelete: "cascade" }),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id, { onDelete: "cascade" }),
    role: c.text("role").notNull(),
    createdAt: c.timestamp("created_at").notNull().$defaultFn(() => new Date()),
  },
  (d) => [
    unique("member_org_user_unique").on(d.organizationId, d.userId),
    index("member_user_idx").on(d.userId),
  ],
);

export const organizationDef = defineTable(
  "organization",
  {
    id: c.id("org"),
    name: c.text("name").notNull(),
    slug: c.string("slug"),
    logo: c.text("logo"),
    metadata: c.text("metadata"),
    clientCode: c.string("client_code").notNull(),
    parentOrganizationId: c.ref("parent_organization_id").references((): AnyCol => organizationDef.columns.id),
    region: c.text("region"),
    city: c.text("city"),
    address: c.text("address"),
    timezone: c.text("timezone"),
    currency: c.text("currency"),
    isDefaultLocation: c.bool("is_default_location").notNull().default(false),
    createdAt: c.timestamp("created_at").notNull().$defaultFn(() => new Date()),
  },
  (d) => [
    unique("organization_slug_unique").on(d.slug),
    unique("organization_client_code_unique").on(d.clientCode),
    index("organization_parent_idx").on(d.parentOrganizationId),
    unique("organization_default_location_unique").on(d.isDefaultLocation).where((t) => sql`is_default_location = true`),
  ],
);
