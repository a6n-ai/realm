import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";
import { MEAL_ITEM_ROLES, MEAL_TIERS, MON_FRI, PLAN_TYPES } from "../../schema/enums";
import type { FileDetail } from "@foundry/storage/model";
import { organizationDef } from "./organizations";



export const foodCategoriesDef = defineTable(
  "food_categories",
  {
    ...c.updatable("fct"),
    publicId: c.alias("public_id", "id"),
    key: c.string("key", 255).notNull(),
    name: c.text("name").notNull(),
    description: c.text("description"),
    image: c.json<FileDetail>("image"),
    template: c.string("template", 64).$type<(typeof planType.enumValues)[number]>().notNull(),
    sortOrder: c.int("sort_order").notNull().default(0),
    active: c.bool("active").notNull().default(true),
    minUnitsPerWeek: c.int("min_units_per_week"),
    maxUnitsPerWeek: c.int("max_units_per_week"),
    baseDeliveryCharge: c.decimal("base_delivery_charge", 2),
    cutoffWeekday: c.text("cutoff_weekday").$type<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun">(),
    cutoffHour: c.int("cutoff_hour"),
    // meal_styles.key of the weekly section this category was made for; null = an ordinary category.
    mealStyle: c.text("meal_style"),
    // Set in Meal styles; null = the defaults in templateOf (lib/catalog/templates.ts).
    unitLabel: c.text("unit_label"),
    maxWeeksPerDelivery: c.int("max_weeks_per_delivery"),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    check("food_categories_min_units_positive", (t) => sql`${t.minUnitsPerWeek} >= 1`),
    check("food_categories_max_units_positive", (t) => sql`${t.maxUnitsPerWeek} >= 1`),
    check("food_categories_delivery_charge_positive", (t) => sql`${t.baseDeliveryCharge} >= 0`),
    check("food_categories_template_enum", (t) => oneOf(t.template, planType.enumValues)),
    unique("food_categories_key_uq").on(t.key),
  ],
);

export const plansDef = defineTable(
  "plans",
  {
    ...c.updatable("pln"),
    publicId: c.alias("public_id", "id"),
    key: c.string("key", 255).notNull(),
    name: c.text("name").notNull(),
    description: c.text("description"),
    foodCategory: c.text("food_category").notNull().default("tiffin"),
    planType: c.string("plan_type", 64).$type<(typeof planType.enumValues)[number]>().notNull().default("tiffin"),
    allowedStartDays: c.json<string[]>("allowed_start_days").notNull().default([...MON_FRI]),
    tagLabel: c.text("tag_label"),
    tagColor: c.text("tag_color"),
    // A section's plan: the diet plan (Veg, Non-Veg) it is shown under. Soft ref to plans.id.
    dietPlanId: c.text("diet_plan_id"),
    active: c.bool("active").notNull().default(true),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    check("plans_planType_enum", (t) => oneOf(t.planType, planType.enumValues)),
    unique("plans_key_uq").on(t.key),
  ],
);

export const dishesDef = defineTable(
  "dishes",
  {
    ...c.updatable("dsh"),
    publicId: c.alias("public_id", "id"),
    name: c.string("name", 255).notNull(),
    description: c.text("description"),
    image: c.json<FileDetail>("image"),
    category: c.text("category"),
    planId: c.ref("plan_id").notNull().references(() => plansDef.columns.id),
    kcalPer100g: c.int("kcal_per_100g"),
    proteinG: c.decimal("protein_g", 1),
    carbsG: c.decimal("carbs_g", 1),
    fatG: c.decimal("fat_g", 1),
    fibreG: c.decimal("fibre_g", 1),
    active: c.bool("active").notNull().default(true),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    unique("dishes_name_unique").on(t.name),
    index("dishes_plan_idx").on(t.planId),
  ],
);

/** What kind of meal a size is (Tiffins, Bowls, Paranthas): the choice under Veg / Non-Veg on /subscribe. */
export const mealStylesDef = defineTable(
  "meal_styles",
  {
    ...c.updatable("mst"),
    publicId: c.alias("public_id", "id"),
    key: c.string("key", 255).notNull(),
    name: c.text("name").notNull(),
    description: c.text("description"),
    icon: c.text("icon"),
    // "plans" = size cards; "weekly" = so many a week, picked from the section's own menu (lib/catalog/meal-styles.ts).
    template: c.text("template").$type<"plans" | "weekly">().notNull().default("plans"),
    // Its own delivery days (bowls: Sunday); null/empty = the shared delivery options. Saved as an option in delivery_frequencies.
    deliveryDays: c.json<string[]>("delivery_days"),
    sortOrder: c.int("sort_order").notNull().default(0),
    active: c.bool("active").notNull().default(true),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    unique("meal_styles_key_uq").on(t.key),
  ],
);

export const mealSizesDef = defineTable(
  "meal_sizes",
  {
    ...c.updatable("msz"),
    publicId: c.alias("public_id", "id"),
    key: c.string("key", 255).notNull(),
    name: c.text("name").notNull(),
    description: c.text("description"),
    planId: c.ref("plan_id").notNull().references(() => plansDef.columns.id),
    // Soft ref to meal_styles.key, like plans.food_category; null = Tiffins (lib/catalog/meal-styles.ts).
    mealStyle: c.text("meal_style"),
    tier: c.string("tier", 64).$type<(typeof mealTier.enumValues)[number]>().notNull(),
    components: c.json<string[]>("components").notNull().default([]),
    kcalMin: c.int("kcal_min").notNull(),
    kcalMax: c.int("kcal_max").notNull(),
    proteinG: c.int("protein_g"),
    carbsG: c.int("carbs_g"),
    fatG: c.int("fat_g"),
    basePrice: c.decimal("base_price", 2).notNull(),
    costPrice: c.decimal("cost_price", 2),
    trial: c.bool("trial").notNull().default(false),
    allowedDays: c.json<string[]>("allowed_days"),
    active: c.bool("active").notNull().default(true),
    custom: c.bool("custom").notNull().default(false),
    compositionKey: c.string("composition_key", 255),
    metadata: c.json<Record<string, unknown>>("metadata").notNull().default({}),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    index("meal_sizes_plan_idx").on(t.planId),
    unique("meal_sizes_composition_key_unique").on(t.compositionKey).where((t) => sql`${t.custom}`),
    check("meal_sizes_tier_enum", (t) => oneOf(t.tier, mealTier.enumValues)),
    unique("meal_sizes_key_uq").on(t.key),
  ],
);

export const mealSizeItemsDef = defineTable(
  "meal_size_items",
  {
    ...c.updatable("msi"),
    publicId: c.alias("public_id", "id"),
    mealSizeId: c.ref("meal_size_id"),
    name: c.text("name").notNull(),
    category: c.text("category").notNull(),
    planId: c.ref("plan_id").notNull().references(() => plansDef.columns.id),
    label: c.text("label"),
    tuAmount: c.decimal("tu_amount", 2).notNull().default("1.00"),
    maxTuAmount: c.decimal("max_tu_amount", 2),
    sortOrder: c.int("sort_order").notNull().default(0),
    role: c.string("role", 64).$type<(typeof mealItemRole.enumValues)[number]>().notNull().default("main"),
  },
  (t) => [
    index("meal_size_items_meal_size_idx").on(t.mealSizeId),
    index("meal_size_items_plan_idx").on(t.planId),
    check("meal_size_items_role_enum", (t) => oneOf(t.role, mealItemRole.enumValues)),
  ],
);

export const addonsDef = defineTable(
  "addons",
  {
    ...c.updatable("adn"),
    publicId: c.alias("public_id", "id"),
    key: c.string("key", 255).notNull(),
    name: c.text("name").notNull(),
    category: c.text("category").notNull(),
    planId: c.ref("plan_id").notNull().references(() => plansDef.columns.id),
    fallbackPlanIds: c.json<string[]>("fallback_plan_ids").notNull().default([]),
    pricePerTiffin: c.decimal("price_per_tiffin", 2).notNull(),
    tuAmount: c.decimal("tu_amount", 2).notNull().default("1.00"),
    maxQty: c.int("max_qty").notNull().default(5),
    active: c.bool("active").notNull().default(true),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    unique("addons_key_uq").on(t.key),
  ],
);

export const deliveryFrequenciesDef = defineTable(
  "delivery_frequencies",
  {
    ...c.updatable("frq"),
    publicId: c.alias("public_id", "id"),
    key: c.string("key", 255).notNull(),
    name: c.text("name").notNull(),
    daysPerWeek: c.int("days_per_week").notNull(),
    weekdays: c.json<string[]>("weekdays"),
    foodCategory: c.text("food_category").notNull().default("tiffin"),
    // meal_styles.key when the option belongs to one style and is kept by it; null = shared.
    mealStyle: c.text("meal_style"),
    active: c.bool("active").notNull().default(true),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    unique("delivery_frequencies_key_uq").on(t.key),
  ],
);

export const durationPackagesDef = defineTable(
  "duration_packages",
  {
    ...c.updatable("dur"),
    publicId: c.alias("public_id", "id"),
    weeks: c.int("weeks").notNull(),
    maxPauses: c.int("max_pauses"),
    maxPauseDaysTotal: c.int("max_pause_days_total"),
    maxPauseStretchDays: c.int("max_pause_stretch_days"),
    active: c.bool("active").notNull().default(true),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    unique("duration_packages_weeks_uq").on(t.weeks),
  ],
);

export const mealTier = { enumValues: MEAL_TIERS };
export const planType = { enumValues: PLAN_TYPES };
export const mealItemRole = { enumValues: MEAL_ITEM_ROLES };
