import { c, defineTable, index, unique } from "@foundry/database/factory";

const users = defineTable(
  "users",
  {
    id: c.id("usr"),
    name: c.string("name").notNull(),
    email: c.string("email").notNull(),
    emailVerified: c.bool("email_verified").notNull().default(false),
    image: c.text("image"),
    status: c.string("status").notNull().default("active"),
    passwordSet: c.bool("password_set").notNull().default(false),
    lastSignInAt: c.timestamp("last_sign_in_at"),
    createdAt: c.timestamp("created_at").notNull(),
    updatedAt: c.timestamp("updated_at").notNull(),
  },
  (t) => [unique("users_email_uq").on(t.email)],
);

const sessions = defineTable(
  "sessions",
  {
    id: c.id("ses"),
    userId: c.ref("user_id").notNull().references(() => users.columns.id, { onDelete: "cascade" }),
    token: c.string("token").notNull(),
    expiresAt: c.timestamp("expires_at").notNull(),
    ipAddress: c.string("ip_address"),
    userAgent: c.text("user_agent"),
    activeOrganizationId: c.string("active_organization_id"),
    activeTeamId: c.string("active_team_id"),
    createdAt: c.timestamp("created_at").notNull(),
    updatedAt: c.timestamp("updated_at").notNull(),
  },
  (t) => [unique("sessions_token_uq").on(t.token), index("session_user_id_idx").on(t.userId)],
);

// Better Auth organization plugin (teams + dynamic access control). Every business row carries organization_id (required).
const organizations = defineTable(
  "organizations",
  {
    id: c.id("org"),
    name: c.string("name").notNull(),
    slug: c.string("slug").notNull(),
    logo: c.text("logo"),
    metadata: c.text("metadata"),
    createdAt: c.timestamp("created_at").notNull(),
  },
  (t) => [unique("organizations_slug_uq").on(t.slug)],
);

const orgRef = () => c.ref("organization_id").references(() => organizations.columns.id);

const members = defineTable(
  "members",
  {
    id: c.id("mem"),
    organizationId: orgRef().notNull(),
    userId: c.ref("user_id").notNull().references(() => users.columns.id, { onDelete: "cascade" }),
    role: c.string("role").notNull().default("member"),
    createdAt: c.timestamp("created_at").notNull(),
  },
  (t) => [unique("members_org_user_uq").on(t.organizationId, t.userId), index("members_user_idx").on(t.userId)],
);

// Better Auth's invitation model. The app sends its own invites (invites table), so this stays empty but must exist.
const invitations = defineTable(
  "invitations",
  {
    id: c.id("ivt"),
    organizationId: orgRef().notNull(),
    email: c.string("email").notNull(),
    role: c.string("role"),
    teamId: c.string("team_id"),
    status: c.string("status").notNull().default("pending"),
    expiresAt: c.timestamp("expires_at").notNull(),
    inviterId: c.ref("inviter_id").notNull().references(() => users.columns.id),
    createdAt: c.timestamp("created_at").notNull(),
  },
  (t) => [index("invitations_org_idx").on(t.organizationId)],
);

const teams = defineTable(
  "teams",
  {
    id: c.id("tea"),
    name: c.string("name").notNull(),
    organizationId: orgRef().notNull(),
    memberCount: c.int("member_count").notNull().default(0),
    createdAt: c.timestamp("created_at").notNull(),
    updatedAt: c.timestamp("updated_at"),
  },
  (t) => [index("teams_org_idx").on(t.organizationId)],
);

const teamMembers = defineTable(
  "team_members",
  {
    id: c.id("tmm"),
    teamId: c.ref("team_id").notNull().references(() => teams.columns.id, { onDelete: "cascade" }),
    userId: c.ref("user_id").notNull().references(() => users.columns.id, { onDelete: "cascade" }),
    membershipKey: c.string("membership_key"),
    createdAt: c.timestamp("created_at"),
  },
  (t) => [unique("team_members_team_user_uq").on(t.teamId, t.userId), unique("team_members_membership_key_uq").on(t.membershipKey)],
);

const organizationRoles = defineTable(
  "organization_roles",
  {
    id: c.id("orl"),
    organizationId: orgRef().notNull(),
    role: c.string("role").notNull(),
    permission: c.text("permission").notNull(),
    createdAt: c.timestamp("created_at").notNull(),
    updatedAt: c.timestamp("updated_at"),
  },
  (t) => [unique("organization_roles_org_role_uq").on(t.organizationId, t.role)],
);

const accounts = defineTable(
  "accounts",
  {
    id: c.id("acc"),
    userId: c.ref("user_id").notNull().references(() => users.columns.id, { onDelete: "cascade" }),
    accountId: c.string("account_id").notNull(),
    providerId: c.string("provider_id").notNull(),
    accessToken: c.text("access_token"),
    refreshToken: c.text("refresh_token"),
    idToken: c.text("id_token"),
    scope: c.text("scope"),
    password: c.text("password"),
    accessTokenExpiresAt: c.timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: c.timestamp("refresh_token_expires_at"),
    createdAt: c.timestamp("created_at").notNull(),
    updatedAt: c.timestamp("updated_at").notNull(),
  },
  (t) => [index("account_user_id_idx").on(t.userId)],
);

const verifications = defineTable(
  "verifications",
  {
    id: c.id("ver"),
    identifier: c.string("identifier").notNull(),
    value: c.text("value").notNull(),
    expiresAt: c.timestamp("expires_at").notNull(),
    createdAt: c.timestamp("created_at").notNull(),
    updatedAt: c.timestamp("updated_at").notNull(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

const rateLimits = defineTable(
  "rate_limits",
  {
    id: c.id("rlm"),
    key: c.string("key").notNull(),
    count: c.int("count").notNull(),
    lastRequest: c.time("last_request").notNull(),
  },
  (t) => [unique("rate_limits_key_uq").on(t.key)],
);

const invites = defineTable(
  "invites",
  {
    ...c.base("inv"),
    organizationId: orgRef().notNull(),
    userId: c.ref("user_id").notNull().references(() => users.columns.id, { onDelete: "cascade" }),
    invitedBy: c.ref("invited_by").notNull().references(() => users.columns.id),
    n: c.int("n").notNull(),
    idempotencyKey: c.string("idempotency_key").notNull(),
    relayMessageId: c.string("relay_message_id"),
    sentAt: c.time("sent_at"),
  },
  (t) => [
    unique("invites_idempotency_key_uq").on(t.idempotencyKey),
    unique("invites_user_org_n_uq").on(t.userId, t.organizationId, t.n),
  ],
);

const auditLog = defineTable("audit_log", {
  ...c.base("aud"),
  organizationId: orgRef().notNull(),
  action: c.string("action").notNull(),
  actorId: c.ref("actor_id").notNull().references(() => users.columns.id),
  target: c.string("target"),
  data: c.json<Record<string, unknown>>("data"),
});

// ---- Sales: where a lead came from, and the enquiries the public form and staff log.

const leadSources = defineTable(
  "lead_sources",
  {
    ...c.updatable("lds"),
    organizationId: orgRef().notNull(),
    // Stored on enquiries, so it never changes after it is made.
    key: c.string("key", 32).notNull(),
    name: c.string("name", 60).notNull(),
    active: c.bool("active").notNull().default(true),
    sort: c.int("sort").notNull().default(0),
  },
  (t) => [unique("lead_sources_org_key_uq").on(t.organizationId, t.key)],
);

const enquiries = defineTable(
  "enquiries",
  {
    ...c.updatable("enq"),
    organizationId: orgRef().notNull(),
    name: c.string("name", 120).notNull(),
    // Whatever the person left: a phone number, a WhatsApp number or an email.
    contact: c.string("contact", 160).notNull(),
    occasion: c.text("occasion").notNull(),
    source: c.string("source", 32).notNull().default("website"),
    // new | contacted | quoted | won | lost
    stage: c.string("stage", 16).notNull().default("new"),
    ownerId: c.ref("owner_id").references(() => users.columns.id),
    nextFollowUpAt: c.int("next_follow_up_at"),
    notes: c.text("notes"),
  },
  (t) => [index("enquiries_org_stage_idx").on(t.organizationId, t.stage, t.createdAt)],
);

const enquiryActivity = defineTable(
  "enquiry_activity",
  {
    ...c.base("eac"),
    organizationId: orgRef().notNull(),
    enquiryId: c.ref("enquiry_id").notNull().references(() => enquiries.columns.id, { onDelete: "cascade" }),
    // note | call | whatsapp | email | stage
    type: c.string("type", 32).notNull(),
    note: c.text("note"),
    data: c.json<Record<string, string | number | null>>("data"),
  },
  (t) => [index("enquiry_activity_enquiry_idx").on(t.enquiryId, t.createdAt)],
);

// ---- Catalogue. Prices are integer paise (INR); the dollar price is worked out at display time.

const categories = defineTable(
  "categories",
  {
    ...c.updatable("cat"),
    organizationId: orgRef().notNull(),
    key: c.string("key", 48).notNull(),
    name: c.string("name", 80).notNull(),
    blurb: c.text("blurb"),
    active: c.bool("active").notNull().default(true),
    sort: c.int("sort").notNull().default(0),
  },
  (t) => [unique("categories_org_key_uq").on(t.organizationId, t.key)],
);

const products = defineTable(
  "products",
  {
    ...c.updatable("prd"),
    organizationId: orgRef().notNull(),
    categoryId: c.ref("category_id").notNull().references(() => categories.columns.id),
    key: c.string("key", 64).notNull(),
    name: c.string("name", 120).notNull(),
    description: c.text("description"),
    // Paise. Null means "ask us": made-to-order pieces are quoted.
    price: c.int("price"),
    // Object key of the photo in the media bucket, once photos are wired.
    photo: c.string("photo", 200),
    // Free-text occasions it suits, comma separated: "wedding,diwali".
    occasions: c.string("occasions", 200),
    active: c.bool("active").notNull().default(true),
    sort: c.int("sort").notNull().default(0),
  },
  (t) => [unique("products_org_key_uq").on(t.organizationId, t.key), index("products_org_category_idx").on(t.organizationId, t.categoryId, t.sort)],
);

export const tables = {
  users,
  sessions,
  organizations,
  members,
  invitations,
  teams,
  teamMembers,
  organizationRoles,
  accounts,
  verifications,
  rateLimits,
  invites,
  auditLog,
  leadSources,
  enquiries,
  enquiryActivity,
  categories,
  products,
};
