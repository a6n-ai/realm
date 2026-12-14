import { discountColumns } from "@foundry/discounts/columns";
import { shortLinkColumns } from "@foundry/shortlinks/columns";
import { c, check, defineTable, index, unique } from "@foundry/database/factory";
import { sql } from "drizzle-orm";
import type { StoredAttachment, SupportHours } from "../lib/tickets/types";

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

// ---- Kitchen (the owner's Indian Meal Plan Master System workbook).
// D1 has no decimals, so measures are integers in fixed units: x10 for kcal/macros/grams,
// fils (AED x100) for money, x1000 for ratios. src/lib/kitchen/units.ts converts.

const kitchenSettings = defineTable(
  "kitchen_settings",
  {
    ...c.updatable("kst"),
    organizationId: orgRef().notNull(),
    // Tier factors, packaging/delivery/labour per day, waste and target food-cost %, cycle start.
    data: c.json<Record<string, number | string>>("data").notNull(),
  },
  (t) => [unique("kitchen_settings_org_uq").on(t.organizationId)],
);

const plans = defineTable(
  "plans",
  {
    ...c.updatable("pln"),
    organizationId: orgRef().notNull(),
    key: c.string("key", 32).notNull(),
    name: c.string("name", 64).notNull(),
    description: c.text("description"),
    // https link to the plan's picture, shown on the public plan builder in place of the bundled plate.
    image: c.text("image"),
    vegOnly: c.bool("veg_only").notNull().default(false),
    sortOrder: c.int("sort_order").notNull().default(0),
    active: c.bool("active").notNull().default(true),
    // Soft ref to food_categories.key; planType is that category's template.
    foodCategory: c.string("food_category", 32).notNull().default("tiffin"),
    planType: c.string("plan_type", 16).notNull().default("tiffin"),
    allowedStartDays: c.json<string[]>("allowed_start_days").notNull().default(["mon", "tue", "wed", "thu", "fri"]),
    // Display only.
    tagLabel: c.string("tag_label", 32),
    tagColor: c.string("tag_color", 32),
  },
  (t) => [unique("plans_org_key_uq").on(t.organizationId, t.key)],
);

const ingredients = defineTable(
  "ingredients",
  {
    ...c.updatable("ing"),
    organizationId: orgRef().notNull(),
    key: c.string("key", 64).notNull(),
    name: c.string("name", 128).notNull(),
    group: c.string("group", 16).notNull(),
    veg: c.bool("veg").notNull(),
    // Per 100 g as served, x10.
    kcal: c.int("kcal").notNull(),
    protein: c.int("protein").notNull(),
    carbs: c.int("carbs").notNull(),
    fat: c.int("fat").notNull(),
    fibre: c.int("fibre").notNull(),
    // Raw buying price per kg in fils, and served weight per raw weight x1000.
    buyPerKg: c.int("buy_per_kg").notNull(),
    yield: c.int("yield").notNull(),
    menuWording: c.string("menu_wording", 128),
    // A retired ingredient is not offered for new recipe lines.
    active: c.bool("active").notNull().default(true),
  },
  (t) => [unique("ingredients_org_key_uq").on(t.organizationId, t.key)],
);

const dishes = defineTable(
  "dishes",
  {
    ...c.updatable("dsh"),
    organizationId: orgRef().notNull(),
    // The workbook's Dish ID, e.g. D01-BF-V1.
    code: c.string("code", 32).notNull(),
    cycleDay: c.int("cycle_day").notNull(),
    slot: c.string("slot", 4).notNull(),
    option: c.string("option", 4).notNull(),
    name: c.string("name", 128).notNull(),
    veg: c.bool("veg").notNull(),
    region: c.string("region", 32),
    description: c.text("description"),
    image: c.text("image"),
    // Plan keys this dish is offered to (the 14-Day Calendar's "Offered to"). Every dish has
    // recipe lines for all four plans, so the lines alone do not say who gets it.
    offeredTo: c.json<string[]>("offered_to").notNull().default([]),
    active: c.bool("active").notNull().default(true),
    // Soft ref to dish_categories.key. Takes over from `slot`.
    category: c.string("category", 32),
    // TiffinGrab's one plan per dish. Empty here: dish_plans says who gets a dish.
    planId: c.ref("plan_id").references(() => plans.columns.id),
    // Per 100 g: whole kcal; protein, carbs, fat and fibre in grams x10.
    kcalPer100g: c.int("kcal_per_100g"),
    proteinG: c.int("protein_g"),
    carbsG: c.int("carbs_g"),
    fatG: c.int("fat_g"),
    fibreG: c.int("fibre_g"),
  },
  (t) => [unique("dishes_org_code_uq").on(t.organizationId, t.code), index("dishes_org_day_idx").on(t.organizationId, t.cycleDay, t.slot)],
);

// One row per ingredient per dish per plan; a dish is offered to a plan when it has lines for it.
const recipeLines = defineTable(
  "recipe_lines",
  {
    ...c.updatable("rcl"),
    organizationId: orgRef().notNull(),
    dishId: c.ref("dish_id").notNull().references(() => dishes.columns.id, { onDelete: "cascade" }),
    planKey: c.string("plan_key", 32).notNull(),
    role: c.string("role", 4).notNull(),
    ingredientId: c.ref("ingredient_id").notNull().references(() => ingredients.columns.id),
    // Served grams x10 for each tier.
    gramsS: c.int("grams_s").notNull(),
    gramsM: c.int("grams_m").notNull(),
    gramsL: c.int("grams_l").notNull(),
    sortOrder: c.int("sort_order").notNull().default(0),
  },
  (t) => [index("recipe_lines_dish_plan_idx").on(t.dishId, t.planKey), index("recipe_lines_ingredient_idx").on(t.ingredientId)],
);

// ---- Catalogue. Table and column names follow TiffinGrab (apps/tiffin-grab/db/schema) so the apps stay
// alike. Money is whole fils, TU amounts and unit sizes whole hundredths, arrays and objects JSON text.
// Rows point at categories by `key` with no foreign key, as TiffinGrab does.

const foodCategories = defineTable(
  "food_categories",
  {
    ...c.updatable("fct"),
    organizationId: orgRef().notNull(),
    key: c.string("key", 32).notNull(),
    name: c.string("name", 64).notNull(),
    description: c.text("description"),
    image: c.json<Record<string, unknown>>("image"),
    template: c.string("template", 16).notNull(),
    sortOrder: c.int("sort_order").notNull().default(0),
    active: c.bool("active").notNull().default(true),
    minUnitsPerWeek: c.int("min_units_per_week"),
    maxUnitsPerWeek: c.int("max_units_per_week"),
    baseDeliveryCharge: c.int("base_delivery_charge"),
  },
  (t) => [
    unique("food_categories_org_key_uq").on(t.organizationId, t.key),
    check("food_categories_min_units_positive", (r) => sql`${r.minUnitsPerWeek} >= 1`),
    check("food_categories_max_units_positive", (r) => sql`${r.maxUnitsPerWeek} >= 1`),
    check("food_categories_delivery_charge_positive", (r) => sql`${r.baseDeliveryCharge} >= 0`),
  ],
);

const dishCategories = defineTable(
  "dish_categories",
  {
    ...c.updatable("slt"),
    organizationId: orgRef().notNull(),
    key: c.string("key", 32).notNull(),
    label: c.string("label", 64).notNull(),
    enabled: c.bool("enabled").notNull().default(false),
    selectable: c.bool("selectable").notNull().default(false),
    weekend: c.bool("weekend").notNull().default(false),
    sortOrder: c.int("sort_order").notNull().default(0),
    // tuUnitSize counts servings (here) in one GU, x100.
    tuUnitType: c.string("tu_unit_type", 8).notNull().default("weight"),
    tuUnitSize: c.int("tu_unit_size").notNull().default(800),
    tuUnitLabel: c.string("tu_unit_label", 16).notNull().default("oz"),
    maxPicksPerTiffin: c.int("max_picks_per_tiffin"),
    icon: c.string("icon", 32),
  },
  (t) => [unique("dish_categories_org_key_uq").on(t.organizationId, t.key)],
);

const categoryPlans = defineTable(
  "category_plans",
  {
    ...c.updatable("cpl"),
    organizationId: orgRef().notNull(),
    categoryId: c.ref("category_id").notNull().references(() => dishCategories.columns.id, { onDelete: "cascade" }),
    planId: c.ref("plan_id").notNull().references(() => plans.columns.id, { onDelete: "cascade" }),
  },
  (t) => [unique("category_plans_category_plan_uq").on(t.categoryId, t.planId), index("category_plans_plan_idx").on(t.planId)],
);

// Gharka only: one dish serves several plans.
const dishPlans = defineTable(
  "dish_plans",
  {
    ...c.updatable("dpl"),
    organizationId: orgRef().notNull(),
    dishId: c.ref("dish_id").notNull().references(() => dishes.columns.id, { onDelete: "cascade" }),
    planId: c.ref("plan_id").notNull().references(() => plans.columns.id, { onDelete: "cascade" }),
  },
  (t) => [unique("dish_plans_dish_plan_uq").on(t.dishId, t.planId), index("dish_plans_plan_idx").on(t.planId)],
);

const mealSizes = defineTable(
  "meal_sizes",
  {
    ...c.updatable("msz"),
    organizationId: orgRef().notNull(),
    key: c.string("key", 64).notNull(),
    name: c.string("name", 128).notNull(),
    description: c.text("description"),
    planId: c.ref("plan_id").notNull().references(() => plans.columns.id),
    // A portion_sizes key.
    tier: c.string("tier", 32).notNull(),
    components: c.json<string[]>("components").notNull().default([]),
    kcalMin: c.int("kcal_min").notNull(),
    kcalMax: c.int("kcal_max").notNull(),
    proteinG: c.int("protein_g"),
    carbsG: c.int("carbs_g"),
    fatG: c.int("fat_g"),
    basePrice: c.int("base_price").notNull(),
    costPrice: c.int("cost_price"),
    trial: c.bool("trial").notNull().default(false),
    allowedDays: c.json<string[]>("allowed_days"),
    active: c.bool("active").notNull().default(true),
    custom: c.bool("custom").notNull().default(false),
    // The meal option here: full | bld | ld-snacks | ld.
    compositionKey: c.string("composition_key", 128),
    metadata: c.json<Record<string, unknown>>("metadata").notNull().default({}),
  },
  (t) => [
    unique("meal_sizes_org_key_uq").on(t.organizationId, t.key),
    index("meal_sizes_plan_idx").on(t.planId),
    unique("meal_sizes_composition_key_uq").on(t.organizationId, t.compositionKey).where((r) => sql`${r.custom} = 1`),
  ],
);

// Gharka only: the sizes a kitchen offers. `key` is made once from the name and never changes.
const portionSizes = defineTable(
  "portion_sizes",
  {
    ...c.updatable("psz"),
    organizationId: orgRef().notNull(),
    key: c.string("key", 32).notNull(),
    name: c.string("name", 64).notNull(),
    // Percent of the recipe grams.
    scale: c.int("scale").notNull(),
    sortOrder: c.int("sort_order").notNull().default(0),
    active: c.bool("active").notNull().default(true),
  },
  (t) => [unique("portion_sizes_org_key_uq").on(t.organizationId, t.key)],
);

// The sizes one plan offers, with its daily targets for each.
const planSizes = defineTable(
  "plan_sizes",
  {
    ...c.updatable("pls"),
    organizationId: orgRef().notNull(),
    planId: c.ref("plan_id").notNull().references(() => plans.columns.id, { onDelete: "cascade" }),
    sizeKey: c.string("size_key", 32).notNull(),
    kcal: c.int("kcal").notNull(),
    protein: c.int("protein"),
  },
  (t) => [unique("plan_sizes_plan_key_uq").on(t.planId, t.sizeKey)],
);

// Gharka only: the times of day a customer picks from. `key` matches the dish category key; `main` marks a full meal.
const mealTimes = defineTable(
  "meal_times",
  {
    ...c.updatable("mtm"),
    organizationId: orgRef().notNull(),
    key: c.string("key", 32).notNull(),
    label: c.string("label", 64).notNull(),
    icon: c.string("icon", 32),
    sortOrder: c.int("sort_order").notNull().default(0),
    active: c.bool("active").notNull().default(true),
    main: c.bool("main").notNull().default(false),
    // Percent of the meal's price.
    priceMultiplier: c.int("price_multiplier").notNull().default(100),
  },
  (t) => [unique("meal_times_org_key_uq").on(t.organizationId, t.key)],
);

// One row is one dish the customer receives.
const mealSizeItems = defineTable(
  "meal_size_items",
  {
    ...c.updatable("msi"),
    organizationId: orgRef().notNull(),
    mealSizeId: c.ref("meal_size_id").notNull().references(() => mealSizes.columns.id, { onDelete: "cascade" }),
    name: c.string("name", 64).notNull(),
    category: c.string("category", 32).notNull(),
    planId: c.ref("plan_id").notNull().references(() => plans.columns.id),
    label: c.string("label", 64),
    // x100.
    tuAmount: c.int("tu_amount").notNull().default(100),
    maxTuAmount: c.int("max_tu_amount"),
    sortOrder: c.int("sort_order").notNull().default(0),
    role: c.string("role", 8).notNull().default("main"),
    mealTimeId: c.ref("meal_time_id").references(() => mealTimes.columns.id),
  },
  (t) => [index("meal_size_items_meal_size_idx").on(t.mealSizeId), index("meal_size_items_plan_idx").on(t.planId)],
);

const menuWeeks = defineTable(
  "menu_weeks",
  {
    ...c.updatable("mnw"),
    organizationId: orgRef().notNull(),
    weekStart: c.string("week_start", 10).notNull(),
    foodCategory: c.string("food_category", 32).notNull().default("tiffin"),
    // draft | ready | released
    status: c.string("status", 8).notNull().default("draft"),
    orderCutoff: c.int("order_cutoff").notNull(),
    releasedAt: c.int("released_at"),
  },
  (t) => [unique("menu_weeks_org_week_category_uq").on(t.organizationId, t.weekStart, t.foodCategory)],
);

const menuItems = defineTable(
  "menu_items",
  {
    ...c.updatable("mni"),
    organizationId: orgRef().notNull(),
    menuWeekId: c.ref("menu_week_id").notNull().references(() => menuWeeks.columns.id, { onDelete: "cascade" }),
    dayOfWeek: c.string("day_of_week", 3).notNull(),
    categoryId: c.ref("category_id").notNull().references(() => dishCategories.columns.id, { onDelete: "restrict" }),
    dishId: c.ref("dish_id").notNull().references(() => dishes.columns.id),
    isDefault: c.bool("is_default").notNull().default(false),
    position: c.int("position").notNull().default(0),
  },
  (t) => [
    unique("menu_items_uq").on(t.menuWeekId, t.dayOfWeek, t.categoryId, t.dishId),
    index("menu_items_dish_idx").on(t.dishId),
    index("menu_items_category_idx").on(t.categoryId),
  ],
);

const mealSelections = defineTable(
  "meal_selections",
  {
    ...c.updatable("msl"),
    organizationId: orgRef().notNull(),
    orderId: c.ref("order_id").notNull().references(() => orders.columns.id, { onDelete: "cascade" }),
    menuWeekId: c.ref("menu_week_id").notNull().references(() => menuWeeks.columns.id),
    dayOfWeek: c.string("day_of_week", 3).notNull(),
    categoryId: c.ref("category_id").notNull().references(() => dishCategories.columns.id, { onDelete: "restrict" }),
    personIndex: c.int("person_index").notNull(),
    pickIndex: c.int("pick_index").notNull().default(1),
    dishId: c.ref("dish_id").notNull().references(() => dishes.columns.id),
  },
  (t) => [
    unique("meal_selections_uq").on(t.orderId, t.menuWeekId, t.dayOfWeek, t.categoryId, t.personIndex, t.pickIndex),
    index("meal_selections_menu_week_idx").on(t.menuWeekId),
    index("meal_selections_category_idx").on(t.categoryId),
    index("meal_selections_dish_idx").on(t.dishId),
  ],
);

// ---- TiffinGrab features Gharka does not use yet. Nothing reads these tables.

const addons = defineTable(
  "addons",
  {
    ...c.updatable("adn"),
    organizationId: orgRef().notNull(),
    key: c.string("key", 32).notNull(),
    name: c.string("name", 64).notNull(),
    category: c.string("category", 32).notNull(),
    planId: c.ref("plan_id").notNull().references(() => plans.columns.id),
    fallbackPlanIds: c.json<string[]>("fallback_plan_ids").notNull().default([]),
    pricePerTiffin: c.int("price_per_tiffin").notNull(),
    tuAmount: c.int("tu_amount").notNull().default(100),
    maxQty: c.int("max_qty").notNull().default(5),
    active: c.bool("active").notNull().default(true),
  },
  (t) => [unique("addons_org_key_uq").on(t.organizationId, t.key)],
);

const deliveryFrequencies = defineTable(
  "delivery_frequencies",
  {
    ...c.updatable("frq"),
    organizationId: orgRef().notNull(),
    key: c.string("key", 32).notNull(),
    name: c.string("name", 64).notNull(),
    daysPerWeek: c.int("days_per_week").notNull(),
    weekdays: c.json<string[]>("weekdays"),
    foodCategory: c.string("food_category", 32).notNull().default("tiffin"),
    active: c.bool("active").notNull().default(true),
  },
  (t) => [unique("delivery_frequencies_org_key_uq").on(t.organizationId, t.key)],
);

const durationPackages = defineTable(
  "duration_packages",
  {
    ...c.updatable("dur"),
    organizationId: orgRef().notNull(),
    // The length number, counted in `unit`; delivery days are derived (lib/order-periods).
    days: c.int("days").notNull().default(1),
    label: c.string("label", 40),
    unit: c.string("unit", 8).notNull().default("days"),
    daySets: c.json<string[][]>("day_sets").notNull().default([["mon", "tue", "wed", "thu", "fri", "sat"]]),
    maxCount: c.int("max_count").notNull().default(1),
    sortOrder: c.int("sort_order").notNull().default(0),
    maxPauses: c.int("max_pauses"),
    maxPauseDaysTotal: c.int("max_pause_days_total"),
    maxPauseStretchDays: c.int("max_pause_stretch_days"),
    active: c.bool("active").notNull().default(true),
  },
  (t) => [unique("duration_packages_org_label_uq").on(t.organizationId, t.label)],
);

const categorySwapPairs = defineTable(
  "category_swap_pairs",
  {
    ...c.updatable("csp"),
    organizationId: orgRef().notNull(),
    fromCategoryId: c.ref("from_category_id").notNull().references(() => dishCategories.columns.id, { onDelete: "cascade" }),
    toCategoryId: c.ref("to_category_id").notNull().references(() => dishCategories.columns.id, { onDelete: "cascade" }),
    planId: c.ref("plan_id").references(() => plans.columns.id, { onDelete: "cascade" }),
    // TU as TiffinGrab writes it, not hundredths.
    exchangeOverrides: c.json<{ giveTu: number; receiveTu: number }[]>("exchange_overrides").notNull().default([]),
    naturalFallback: c.bool("natural_fallback").notNull().default(true),
    receivesMissing: c.bool("receives_missing").notNull().default(false),
    mealSizeId: c.ref("meal_size_id").references(() => mealSizes.columns.id, { onDelete: "cascade" }),
  },
  (t) => [
    unique("category_swap_pairs_pair_uq").on(t.fromCategoryId, t.toCategoryId, t.planId).where((r) => sql`${r.mealSizeId} IS NULL`),
    unique("category_swap_pairs_pair_meal_size_uq")
      .on(t.fromCategoryId, t.toCategoryId, t.mealSizeId)
      .where((r) => sql`${r.mealSizeId} IS NOT NULL`),
    unique("category_swap_pairs_pair_null_plan_uq")
      .on(t.fromCategoryId, t.toCategoryId)
      .where((r) => sql`${r.planId} IS NULL AND ${r.mealSizeId} IS NULL`),
    index("category_swap_pairs_meal_size_idx").on(t.mealSizeId),
    index("category_swap_pairs_to_category_idx").on(t.toCategoryId),
    index("category_swap_pairs_plan_idx").on(t.planId),
  ],
);

const customMealPricing = defineTable(
  "custom_meal_pricing",
  {
    ...c.updatable("cmp"),
    organizationId: orgRef().notNull(),
    categoryId: c.ref("category_id").notNull().references(() => dishCategories.columns.id, { onDelete: "cascade" }),
    planId: c.ref("plan_id").notNull().references(() => plans.columns.id, { onDelete: "cascade" }),
    pricePerTu: c.int("price_per_tu").notNull(),
    maxTu: c.int("max_tu"),
    active: c.bool("active").notNull().default(true),
  },
  (t) => [
    unique("custom_meal_pricing_category_plan_uq").on(t.categoryId, t.planId),
    index("custom_meal_pricing_plan_idx").on(t.planId),
  ],
);

const menuSideDefaults = defineTable(
  "menu_side_defaults",
  {
    ...c.updatable("msd"),
    organizationId: orgRef().notNull(),
    categoryId: c.ref("category_id").notNull().references(() => dishCategories.columns.id, { onDelete: "cascade" }),
    role: c.string("role", 8).notNull(),
    sourceCategoryId: c.ref("source_category_id").notNull().references(() => dishCategories.columns.id, { onDelete: "cascade" }),
  },
  (t) => [unique("menu_side_defaults_uq").on(t.categoryId, t.role)],
);

const menuDaySides = defineTable(
  "menu_day_sides",
  {
    ...c.updatable("mds"),
    organizationId: orgRef().notNull(),
    menuWeekId: c.ref("menu_week_id").notNull().references(() => menuWeeks.columns.id, { onDelete: "cascade" }),
    dayOfWeek: c.string("day_of_week", 3).notNull(),
    categoryId: c.ref("category_id").notNull().references(() => dishCategories.columns.id, { onDelete: "cascade" }),
    role: c.string("role", 8).notNull(),
    sourceCategoryId: c.ref("source_category_id").references(() => dishCategories.columns.id, { onDelete: "cascade" }),
    dishId: c.ref("dish_id").references(() => dishes.columns.id, { onDelete: "cascade" }),
  },
  (t) => [
    unique("menu_day_sides_uq").on(t.menuWeekId, t.dayOfWeek, t.categoryId, t.role),
    check("menu_day_sides_one_source", (r) => sql`(${r.sourceCategoryId} is null) <> (${r.dishId} is null)`),
  ],
);

const mealRules = defineTable(
  "meal_rules",
  {
    ...c.updatable("mlr"),
    organizationId: orgRef().notNull(),
    name: c.string("name", 128),
    description: c.text("description"),
    scopePlanId: c.ref("scope_plan_id").references(() => plans.columns.id, { onDelete: "cascade" }),
    scopeMealSizeId: c.ref("scope_meal_size_id").references(() => mealSizes.columns.id, { onDelete: "cascade" }),
    matchMode: c.string("match_mode", 8).notNull().default("all"),
    action: c.string("action", 24).notNull().default("max_qualifying"),
    actionValue: c.int("action_value"),
    priority: c.int("priority").notNull().default(0),
    enabled: c.bool("enabled").notNull().default(true),
    planId: c.ref("plan_id").references(() => plans.columns.id, { onDelete: "cascade" }),
    categoryKey: c.string("category_key", 32),
    condition: c.string("condition", 24),
    maxCount: c.int("max_count"),
  },
  (t) => [
    index("meal_rules_scope_plan_idx").on(t.scopePlanId),
    index("meal_rules_scope_meal_size_idx").on(t.scopeMealSizeId),
    index("meal_rules_plan_idx").on(t.planId),
  ],
);

const mealRuleConditions = defineTable(
  "meal_rule_conditions",
  {
    ...c.updatable("mrc"),
    organizationId: orgRef().notNull(),
    ruleId: c.ref("rule_id").notNull().references(() => mealRules.columns.id, { onDelete: "cascade" }),
    field: c.string("field", 16).notNull(),
    operator: c.string("operator", 24).notNull(),
    valueIds: c.json<string[]>("value_ids"),
    valueKeys: c.json<string[]>("value_keys"),
    valueText: c.text("value_text"),
  },
  (t) => [index("meal_rule_conditions_rule_idx").on(t.ruleId)],
);

// ---- Customers. A customer belongs to one kitchen; user_id links them once they sign up.

const customers = defineTable(
  "customers",
  {
    ...c.updatable("cus"),
    organizationId: orgRef().notNull(),
    userId: c.ref("user_id").references(() => users.columns.id),
    name: c.string("name", 120).notNull(),
    // Stored lower-case; one customer per email or phone in a kitchen.
    email: c.string("email", 254),
    phone: c.string("phone", 32),
    source: c.string("source", 32),
    notes: c.text("notes"),
    // Dietary needs and allergies, as the customer wrote them.
    dietary: c.text("dietary"),
    // Made the first time the customer is shown it.
    referralCode: c.string("referral_code", 16),
  },
  (t) => [
    unique("customers_org_email_uq").on(t.organizationId, t.email),
    unique("customers_org_phone_uq").on(t.organizationId, t.phone),
    unique("customers_org_user_uq").on(t.organizationId, t.userId),
    unique("customers_referral_code_uq").on(t.referralCode),
    index("customers_org_created_idx").on(t.organizationId, t.createdAt),
  ],
);

// UAE addresses: no postcodes, so building + area + emirate, and a note for the driver.
const customerAddresses = defineTable(
  "customer_addresses",
  {
    ...c.updatable("cad"),
    organizationId: orgRef().notNull(),
    customerId: c.ref("customer_id").notNull().references(() => customers.columns.id),
    label: c.string("label", 32).notNull().default("Home"),
    building: c.string("building", 160).notNull(),
    street: c.string("street", 160),
    area: c.string("area", 80).notNull(),
    emirate: c.string("emirate", 32).notNull().default("Dubai"),
    instructions: c.text("instructions"),
    isDefault: c.bool("is_default").notNull().default(false),
  },
  (t) => [index("customer_addresses_customer_idx").on(t.customerId)],
);

// ---- Orders. One order is one plan bought: plan + portion + meals for a number of delivery days.
// Money is in fils and priced on the server from `plans`; the price is snapshotted on the order.

const orders = defineTable(
  "orders",
  {
    ...c.updatable("ord"),
    organizationId: orgRef().notNull(),
    ownerId: c.ref("owner_id").references(() => users.columns.id),
    customerId: c.ref("customer_id").notNull().references(() => customers.columns.id),
    planKey: c.string("plan_key", 32).notNull(),
    tier: c.string("tier", 32).notNull(),
    meals: c.string("meals", 16).notNull().default("full"),
    days: c.int("days").notNull(),
    // The frequency's weekdays at order time ("mon".."sun"); null on orders that run on the kitchen's days.
    deliveryWeekdays: c.json<string[]>("delivery_weekdays"),
    startDate: c.string("start_date", 10).notNull(),
    pricePerDay: c.int("price_per_day").notNull(),
    // Duration discount snapshotted at order time: percent x100 (1000 = 10%) and the fils taken off.
    discountPct: c.int("discount_pct").notNull().default(0),
    discount: c.int("discount").notNull().default(0),
    total: c.int("total").notNull(),
    // Coins spent on the order and their value in fils; `total` is already after it.
    coinsUsed: c.int("coins_used").notNull().default(0),
    coinDiscount: c.int("coin_discount").notNull().default(0),
    // The VAT rate on the day of the sale, so a later change leaves this order as it was.
    vatBps: c.int("vat_bps").notNull().default(0),
    // pending (not started) | active | cancelled | completed. Paid-ness lives on payment_status.
    status: c.string("status", 16).notNull().default("active"),
    paymentStatus: c.string("payment_status", 16).notNull().default("unpaid"),
    addressId: c.ref("address_id").references(() => customerAddresses.columns.id),
    // What the driver gets, frozen at order time; editing the saved address does not move it.
    addressText: c.text("address_text"),
    notes: c.text("notes"),
    source: c.string("source", 16).notNull().default("staff"),
    mealSizeId: c.ref("meal_size_id").references(() => mealSizes.columns.id),
    // The delivery time slot picked at order time ("03:00-06:00"), copied so a settings change leaves it. Null = no slot.
    deliverySlot: c.string("delivery_slot", 32),
  },
  (t) => [index("orders_org_status_idx").on(t.organizationId, t.status, t.createdAt), index("orders_customer_idx").on(t.customerId)],
);

const deliveries = defineTable(
  "deliveries",
  {
    ...c.updatable("dlv"),
    organizationId: orgRef().notNull(),
    orderId: c.ref("order_id").notNull().references(() => orders.columns.id),
    date: c.string("date", 10).notNull(),
    // scheduled | paused | cancelled
    status: c.string("status", 16).notNull().default("scheduled"),
    // 9 PM Dubai the evening before, frozen per row so a later settings change never re-judges a past day.
    cutoffAt: c.int("cutoff_at").notNull(),
    // Set on the day added to the end of the plan to make up for a paused one.
    makeupFor: c.ref("makeup_for"),
    // Set while the day is paused because the kitchen is closed; removing the holiday undoes it.
    holidayId: c.ref("holiday_id"),
  },
  (t) => [unique("deliveries_order_date_uq").on(t.orderId, t.date), index("deliveries_org_date_idx").on(t.organizationId, t.date)],
);

const orderActivity = defineTable(
  "order_activity",
  {
    ...c.base("oac"),
    organizationId: orgRef().notNull(),
    orderId: c.ref("order_id").notNull().references(() => orders.columns.id),
    type: c.string("type", 32).notNull(),
    data: c.json<Record<string, unknown>>("data"),
  },
  (t) => [index("order_activity_order_idx").on(t.orderId, t.createdAt)],
);

// Customer emails waiting for Relay. A row is written in the same batch as the change it tells about.
const relayOutbox = defineTable(
  "relay_outbox",
  {
    ...c.base("rob"),
    organizationId: orgRef().notNull(),
    event: c.string("event", 32).notNull(),
    idempotencyKey: c.string("idempotency_key", 160).notNull(),
    recipientId: c.ref("recipient_id").notNull(),
    recipientEmail: c.string("recipient_email", 254).notNull(),
    payload: c.json<Record<string, unknown>>("payload"),
    // pending | sent | suppressed | failed
    status: c.string("status", 16).notNull().default("pending"),
    attempts: c.int("attempts").notNull().default(0),
    nextAttemptAt: c.int("next_attempt_at").notNull(),
    leaseUntil: c.int("lease_until"),
    lastError: c.text("last_error"),
    relayMessageId: c.string("relay_message_id", 64),
    sentAt: c.int("sent_at"),
  },
  (t) => [
    unique("relay_outbox_key_uq").on(t.idempotencyKey),
    index("relay_outbox_due_idx").on(t.status, t.nextAttemptAt),
    index("relay_outbox_org_idx").on(t.organizationId, t.createdAt),
  ],
);

// A kitchen's own wording for one automatic email. No row means the built-in text in src/lib/notify/templates.ts.
const notificationTemplates = defineTable(
  "notification_templates",
  {
    ...c.updatable("ntp"),
    organizationId: orgRef().notNull(),
    event: c.string("event", 32).notNull(),
    subject: c.string("subject", 200).notNull(),
    // Plain text, paragraphs split by a blank line, {{variables}} from the event's list.
    body: c.text("body").notNull(),
    // The summary card, one "Label: {{variable}}" row per line. Null means the built-in card; empty means none.
    details: c.text("details"),
  },
  (t) => [unique("notification_templates_event_uq").on(t.organizationId, t.event)],
);

// Reminder timing per kitchen. A null day count means that reminder is off.
const notificationSettings = defineTable(
  "notification_settings",
  {
    ...c.updatable("nst"),
    organizationId: orgRef().notNull(),
    // Days after an order is booked, while it is still unpaid.
    paymentReminderDays: c.int("payment_reminder_days"),
    // Days before a plan ends, when the customer has no later plan.
    renewalReminderDays: c.int("renewal_reminder_days"),
  },
  (t) => [unique("notification_settings_org_uq").on(t.organizationId)],
);

// ---- Inquiries: leads before they buy. One row per person in a kitchen; a repeat contact
// is a "reinquiry" activity on the same row. Converting links the customer and the order.

const inquiries = defineTable(
  "inquiries",
  {
    ...c.updatable("inq"),
    organizationId: orgRef().notNull(),
    name: c.string("name", 120),
    phone: c.string("phone", 32),
    email: c.string("email", 254),
    source: c.string("source", 32),
    // new | contacted | quoted | follow_up | converted | lost
    stage: c.string("stage", 16).notNull().default("new"),
    nextFollowUpAt: c.int("next_follow_up_at"),
    ownerId: c.ref("owner_id").references(() => users.columns.id),
    customerId: c.ref("customer_id").references(() => customers.columns.id),
    orderId: c.ref("order_id").references(() => orders.columns.id),
    planInterest: c.string("plan_interest", 32),
    tierInterest: c.string("tier_interest", 32),
    daysInterest: c.int("days_interest"),
    preferredStart: c.string("preferred_start", 10),
    lostReason: c.string("lost_reason", 32),
    notes: c.text("notes"),
  },
  (t) => [
    unique("inquiries_org_phone_uq").on(t.organizationId, t.phone),
    unique("inquiries_org_email_uq").on(t.organizationId, t.email),
    index("inquiries_org_stage_idx").on(t.organizationId, t.stage, t.createdAt),
  ],
);

const inquiryActivity = defineTable(
  "inquiry_activity",
  {
    ...c.base("iac"),
    organizationId: orgRef().notNull(),
    inquiryId: c.ref("inquiry_id").notNull().references(() => inquiries.columns.id),
    type: c.string("type", 32).notNull(),
    note: c.text("note"),
    data: c.json<Record<string, string | number | null>>("data"),
  },
  (t) => [index("inquiry_activity_inquiry_idx").on(t.inquiryId, t.createdAt)],
);

// ---- Support tickets, TiffinGrab's shape. A customer's request, logged and answered by staff.

const tickets = defineTable(
  "tickets",
  {
    ...c.updatable("tkt"),
    organizationId: orgRef().notNull(),
    customerId: c.ref("customer_id").notNull().references(() => customers.columns.id),
    orderId: c.ref("order_id").references(() => orders.columns.id),
    subject: c.string("subject", 160).notNull(),
    category: c.string("category", 32).notNull(),
    subcategory: c.string("subcategory", 40),
    // open | in_progress | waiting_on_customer | resolved | closed
    status: c.string("status", 24).notNull().default("open"),
    // low | normal | high | urgent
    priority: c.string("priority", 8).notNull().default("normal"),
    ownerId: c.ref("owner_id").references(() => users.columns.id),
    lastMessageAt: c.int("last_message_at").notNull(),
    closedAt: c.int("closed_at"),
    rating: c.int("rating"),
    ratingNote: c.string("rating_note", 500),
    ratedAt: c.int("rated_at"),
  },
  (t) => [
    index("tickets_org_status_idx").on(t.organizationId, t.status, t.lastMessageAt),
    index("tickets_customer_idx").on(t.customerId),
  ],
);

const ticketMessages = defineTable(
  "ticket_messages",
  {
    ...c.base("tms"),
    organizationId: orgRef().notNull(),
    ticketId: c.ref("ticket_id").notNull().references(() => tickets.columns.id),
    // customer | staff | system
    authorType: c.string("author_type", 8).notNull(),
    // The staff member who wrote it, or who typed in what the customer said.
    authorId: c.ref("author_id").references(() => users.columns.id),
    // Staff only: never emailed, and customer screens must leave it out.
    internal: c.bool("internal").notNull().default(false),
    body: c.text("body").notNull(),
    attachments: c.json<StoredAttachment[]>("attachments"),
  },
  (t) => [index("ticket_messages_ticket_idx").on(t.ticketId, t.createdAt)],
);

// ---- Payments. Money in fils. A Stripe payment is a Checkout link sent to the customer; cash,
// bank transfer and card-terminal payments are recorded by staff as already paid.

// One row per kitchen: the integrations blob (@foundry/payments keeps Stripe under "stripe", keys sealed).
const integrationsConfig = defineTable(
  "integrations_config",
  {
    ...c.updatable("icf"),
    organizationId: orgRef().notNull(),
    data: c.json<Record<string, unknown>>("data").notNull().default({}),
  },
  (t) => [unique("integrations_config_org_uq").on(t.organizationId)],
);

const payments = defineTable(
  "payments",
  {
    ...c.updatable("pay"),
    organizationId: orgRef().notNull(),
    orderId: c.ref("order_id").notNull().references(() => orders.columns.id),
    customerId: c.ref("customer_id").notNull().references(() => customers.columns.id),
    // stripe | cash | bank_transfer | card_terminal
    method: c.string("method", 16).notNull(),
    // pending (Stripe link not paid yet) | paid | cancelled
    status: c.string("status", 16).notNull().default("pending"),
    amount: c.int("amount").notNull(),
    // Running total refunded; Stripe's charge.refunded carries the absolute figure, so it is set, not added.
    refunded: c.int("refunded").notNull().default(0),
    paidAt: c.timestamp("paid_at"),
    reference: c.string("reference", 128),
    note: c.text("note"),
    // Stripe: the Checkout Session, its URL and expiry, and the PaymentIntent once paid.
    sessionId: c.string("session_id", 128),
    checkoutUrl: c.text("checkout_url"),
    expiresAt: c.timestamp("expires_at"),
    intentId: c.string("intent_id", 128),
  },
  (t) => [
    index("payments_org_created_idx").on(t.organizationId, t.createdAt),
    index("payments_order_idx").on(t.orderId),
    unique("payments_intent_uq").on(t.intentId),
  ],
);

// ---- Discounts: a percent off a plan bought for at least min_days delivery days. The best
// active rule that the order's length reaches applies; it is priced on the server only.

const discounts = defineTable(
  "discounts",
  {
    ...c.updatable("dsc"),
    organizationId: orgRef().notNull(),
    // TiffinGrab's rule columns, keeping the names Gharka already ships.
    ...discountColumns(),
    name: c.string("label", 80).notNull(),
    minTiffins: c.int("min_days").notNull(),
    // Percent x100: 1000 = 10%. Amounts are fils.
    percent: c.int("pct").notNull(),
  },
  (t) => [index("discounts_org_idx").on(t.organizationId, t.minTiffins)],
);

// The picks of a signed-in customer who has not ordered: one each, for staff to follow up.
const checkoutDrafts = defineTable(
  "checkout_drafts",
  {
    id: c.id("drf"),
    organizationId: orgRef().notNull(),
    // Null for a visitor who asked for a sign-in code and never entered it: email and name are all we have.
    customerId: c.ref("customer_id").references(() => customers.columns.id, { onDelete: "cascade" }),
    email: c.string("email", 254),
    name: c.string("name", 80),
    plan: c.string("plan", 64).notNull(),
    portion: c.string("portion", 32).notNull(),
    meals: c.string("meals", 200).notNull(),
    freq: c.string("freq", 64),
    days: c.int("days").notNull(),
    periodId: c.string("period_id", 64),
    periodCount: c.int("period_count"),
    weekdays: c.string("weekdays", 40),
    // The first and last day, for a custom period only.
    startDate: c.string("start_date", 10),
    endDate: c.string("end_date", 10),
    createdAt: c.time("created_at").notNull(),
    updatedAt: c.time("updated_at").notNull(),
    dismissedAt: c.time("dismissed_at"),
  },
  (t) => [unique("checkout_drafts_customer_uq").on(t.organizationId, t.customerId), unique("checkout_drafts_email_uq").on(t.organizationId, t.email), index("checkout_drafts_updated_idx").on(t.organizationId, t.updatedAt)],
);

// ---- Promotions: marketing offers staff place on the public site (bar, popup, hero sticker,
// offer cards). Live while active and today is inside starts_on..ends_on (business timezone).

const promotions = defineTable(
  "promotions",
  {
    ...c.updatable("prm"),
    organizationId: orgRef().notNull(),
    title: c.string("title", 120).notNull(),
    blurb: c.string("blurb", 160),
    // Short headline for the hero sticker and the card ("15% off"); null falls back to the title.
    badge: c.string("badge", 24),
    imageUrl: c.string("image_url", 500),
    // Shown with a copy button; Ghar Ka has no coupon checkout yet, so it is text only.
    code: c.string("code", 64),
    ctaLabel: c.string("cta_label", 40).notNull(),
    ctaHref: c.string("cta_href", 500),
    // Comma separated PROMO_PLACEMENTS: "bar,popup".
    placements: c.string("placements", 64).notNull(),
    startsOn: c.string("starts_on", 10),
    endsOn: c.string("ends_on", 10),
    active: c.bool("active").notNull().default(true),
    priority: c.int("priority").notNull().default(0),
  },
  (t) => [index("promotions_org_idx").on(t.organizationId, t.active, t.priority)],
);

// ---- Business settings: one row per kitchen, plus dated cutoff changes and holidays.
// No row means the defaults in src/lib/rules.ts.

const appSettings = defineTable(
  "app_settings",
  {
    ...c.updatable("set"),
    organizationId: orgRef().notNull(),
    // Percent x100; null means discounts are not capped.
    maxDiscountPct: c.int("max_discount_pct"),
    timeZone: c.string("time_zone", 64).notNull(),
    // Weekdays that deliver, 0 = Sunday .. 6 = Saturday, comma separated: "1,2,3,4,5,6".
    deliveryDays: c.string("delivery_days", 13).notNull(),
    // Whole hour 0-23 the evening before a delivery.
    cutoffHour: c.int("cutoff_hour").notNull(),
    // Coins (src/lib/coins). The defaults award nothing.
    coinValueFils: c.int("coin_value_fils").notNull().default(10),
    coinEarnBps: c.int("coin_earn_bps").notNull().default(0),
    coinMaxPct: c.int("coin_max_pct").notNull().default(50),
    referrerCoins: c.int("referrer_coins").notNull().default(0),
    friendCoins: c.int("friend_coins").notNull().default(0),
    // Null means no limit.
    referralMaxPerReferrer: c.int("referral_max_per_referrer"),
    // What a customer may pause on one order (src/lib/orders/pause-limits.ts). Null means no limit.
    maxPauses: c.int("max_pauses"),
    maxPauseDays: c.int("max_pause_days"),
    maxPauseStretch: c.int("max_pause_stretch"),
    // VAT already inside every price, percent x100 (500 = 5%). 0 = not shown.
    vatBps: c.int("vat_bps").notNull().default(0),
    // Null means unset.
    supportHours: c.json<SupportHours>("support_hours"),
    // Delivery time slots on offer, a JSON list like ["03:00-06:00","06:00-09:00"]. Null or empty = no slot asked.
    deliverySlots: c.json<string[]>("delivery_slots"),
  },
  (t) => [unique("app_settings_org_uq").on(t.organizationId)],
);

// Delivery dates that close at another hour than app_settings.cutoff_hour. untilDate null = until cancelled.
const cutoffChanges = defineTable(
  "cutoff_changes",
  {
    ...c.updatable("cut"),
    organizationId: orgRef().notNull(),
    fromDate: c.string("from_date", 10).notNull(),
    untilDate: c.string("until_date", 10),
    hour: c.int("hour").notNull(),
    cancelledAt: c.int("cancelled_at"),
  },
  (t) => [index("cutoff_changes_org_idx").on(t.organizationId, t.fromDate)],
);

const holidays = defineTable(
  "holidays",
  {
    ...c.updatable("hol"),
    organizationId: orgRef().notNull(),
    date: c.string("date", 10).notNull(),
    name: c.string("name", 80).notNull(),
  },
  (t) => [unique("holidays_org_date_uq").on(t.organizationId, t.date)],
);

// ---- Lead sources and owner assignment. No lead_sources rows means the built-in six (lib/lead-sources).

const leadSources = defineTable(
  "lead_sources",
  {
    ...c.updatable("lds"),
    organizationId: orgRef().notNull(),
    // Stored on inquiries and customers, so it never changes after it is made.
    key: c.string("key", 32).notNull(),
    name: c.string("name", 60).notNull(),
    active: c.bool("active").notNull().default(true),
    sort: c.int("sort").notNull().default(0),
  },
  (t) => [unique("lead_sources_org_key_uq").on(t.organizationId, t.key)],
);

// Support ticket categories and their subcategories (parent_key not ""). No rows means the built-in list (lib/tickets/categories).
const ticketCategories = defineTable(
  "ticket_categories",
  {
    ...c.updatable("tkc"),
    organizationId: orgRef().notNull(),
    // Stored on tickets, so it never changes after it is made. Unique within its parent.
    key: c.string("key", 40).notNull(),
    // "" for a category, so the unique index also covers top-level keys (SQLite treats NULLs as distinct).
    parentKey: c.string("parent_key", 40).notNull().default(""),
    name: c.string("name", 60).notNull(),
    active: c.bool("active").notNull().default(true),
    sort: c.int("sort").notNull().default(0),
  },
  (t) => [unique("ticket_categories_org_parent_key_uq").on(t.organizationId, t.parentKey, t.key)],
);

// Who a new inquiry or order goes to. No row means the person who created it.
const ownerRules = defineTable(
  "owner_rules",
  {
    ...c.updatable("own"),
    organizationId: orgRef().notNull(),
    // "inquiry", "order", or "inquiry:<source key>" which wins over "inquiry".
    scope: c.string("scope", 48).notNull(),
    // creator | round_robin | percentage
    strategy: c.string("strategy", 16).notNull(),
    members: c.json<{ userId: string; weight: number }[]>("members").notNull(),
    // The last person round robin picked.
    cursor: c.string("cursor"),
  },
  (t) => [unique("owner_rules_org_scope_uq").on(t.organizationId, t.scope)],
);

// ---- Wallet: a customer's AED credit. Signed fils, one row per movement; the balance is the sum.
// credit/debit are staff adjustments, payment spends on an order, refund puts a wallet payment back.

const walletEntries = defineTable(
  "wallet_entries",
  {
    ...c.base("wal"),
    organizationId: orgRef().notNull(),
    customerId: c.ref("customer_id").notNull().references(() => customers.columns.id),
    amount: c.int("amount").notNull(),
    type: c.string("type", 16).notNull(),
    orderId: c.ref("order_id").references(() => orders.columns.id),
    paymentId: c.ref("payment_id").references(() => payments.columns.id),
    note: c.text("note"),
  },
  (t) => [index("wallet_entries_customer_idx").on(t.customerId, t.createdAt), index("wallet_entries_org_idx").on(t.organizationId, t.createdAt)],
);

// ---- Coins: reward points, never money. Signed, one row per movement; the balance is the sum.
// The unique key writes each reward or return of an order at most once (NULL order ids never collide).

const coinEntries = defineTable(
  "coin_entries",
  {
    ...c.base("coi"),
    organizationId: orgRef().notNull(),
    customerId: c.ref("customer_id").notNull().references(() => customers.columns.id),
    coins: c.int("coins").notNull(),
    kind: c.string("kind", 24).notNull(),
    // No foreign key: a re-import removes orders.
    orderId: c.ref("order_id"),
    note: c.text("note"),
  },
  (t) => [
    unique("coin_entries_order_uq").on(t.orderId, t.customerId, t.kind),
    index("coin_entries_customer_idx").on(t.customerId, t.createdAt),
    index("coin_entries_org_idx").on(t.organizationId, t.createdAt),
  ],
);

const referrals = defineTable(
  "referrals",
  {
    ...c.base("ref"),
    organizationId: orgRef().notNull(),
    referrerCustomerId: c.ref("referrer_customer_id").notNull().references(() => customers.columns.id),
    friendCustomerId: c.ref("friend_customer_id").notNull().references(() => customers.columns.id),
    // joined | rewarded | reversed
    status: c.string("status", 16).notNull().default("joined"),
    orderId: c.ref("order_id"),
    referrerCoins: c.int("referrer_coins").notNull().default(0),
    friendCoins: c.int("friend_coins").notNull().default(0),
  },
  (t) => [
    unique("referrals_friend_uq").on(t.friendCustomerId),
    index("referrals_referrer_idx").on(t.referrerCustomerId),
    index("referrals_org_idx").on(t.organizationId, t.createdAt),
  ],
);

// Stripe retries and replays webhooks; an event id is applied once.
const stripeEvents = defineTable(
  "stripe_events",
  {
    ...c.base("sev"),
    organizationId: orgRef().notNull(),
    eventId: c.string("event_id", 128).notNull(),
    type: c.string("type", 64).notNull(),
  },
  (t) => [unique("stripe_events_event_uq").on(t.eventId)],
);

// Links staff send to customers. `target` is built by the server (src/lib/estimate/link.ts).
const shortLinks = defineTable(
  "short_links",
  { ...c.base("lnk"), organizationId: orgRef().notNull(), ...shortLinkColumns() },
  (t) => [unique("short_links_code_uq").on(t.code)],
);

export const tables = {
  users,
  organizations,
  members,
  invitations,
  teams,
  teamMembers,
  organizationRoles,
  sessions,
  accounts,
  verifications,
  rateLimits,
  invites,
  auditLog,
  kitchenSettings,
  plans,
  ingredients,
  dishes,
  recipeLines,
  foodCategories,
  dishCategories,
  categoryPlans,
  dishPlans,
  mealSizes,
  mealTimes,
  portionSizes,
  planSizes,
  mealSizeItems,
  menuWeeks,
  menuItems,
  mealSelections,
  addons,
  deliveryFrequencies,
  durationPackages,
  categorySwapPairs,
  customMealPricing,
  menuSideDefaults,
  menuDaySides,
  mealRules,
  mealRuleConditions,
  customers,
  customerAddresses,
  orders,
  deliveries,
  orderActivity,
  relayOutbox,
  notificationTemplates,
  notificationSettings,
  inquiries,
  inquiryActivity,
  tickets,
  ticketMessages,
  integrationsConfig,
  payments,
  stripeEvents,
  discounts,
  promotions,
  walletEntries,
  coinEntries,
  referrals,
  checkoutDrafts,
  appSettings,
  cutoffChanges,
  holidays,
  leadSources,
  ticketCategories,
  ownerRules,
  shortLinks,
};
