import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";
import { WEEK_DAYS } from "../../schema/enums";
import { organizationDef } from "./organizations";
import { plansDef, mealSizesDef, dishesDef, mealItemRole } from "./catalog";
import { ordersDef } from "./orders";



export const dishCategoriesDef = defineTable(
  "dish_categories",
  {
    ...c.updatable("slt"),
    publicId: c.alias("public_id", "id"),
    key: c.string("key", 255).notNull(),
    label: c.text("label").notNull(),
    enabled: c.bool("enabled").notNull().default(false),
    selectable: c.bool("selectable").notNull().default(false),
    weekend: c.bool("weekend").notNull().default(false),
    sortOrder: c.int("sort_order").notNull().default(0),
    tuUnitType: c.string("tu_unit_type", 64).$type<(typeof tuUnitType.enumValues)[number]>().notNull().default("weight"),
    tuUnitSize: c.decimal("tu_unit_size", 2).notNull().default("8.00"),
    tuUnitLabel: c.text("tu_unit_label").notNull().default("oz"),
    maxPicksPerTiffin: c.int("max_picks_per_tiffin"),
    icon: c.text("icon"),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    unique("dish_categories_key_unique").on(t.key),
    check("dish_categories_tuUnitType_enum", (t) => oneOf(t.tuUnitType, tuUnitType.enumValues)),
  ],
);

export const categorySwapPairsDef = defineTable(
  "category_swap_pairs",
  {
    ...c.updatable("csp"),
    publicId: c.alias("public_id", "id"),
    fromCategoryId: c.ref("from_category_id"),
    toCategoryId: c.ref("to_category_id"),
    planId: c.ref("plan_id").references(() => plansDef.columns.id, { onDelete: "cascade" }),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
    exchangeOverrides: c.json<{ giveTu: number; receiveTu: number }[]>("exchange_overrides").notNull().default([]),
    naturalFallback: c.bool("natural_fallback").notNull().default(true),
    receivesMissing: c.bool("receives_missing").notNull().default(false),
    mealSizeId: c.ref("meal_size_id").references(() => mealSizesDef.columns.id, { onDelete: "cascade" }),
  },
  (t) => [
    unique("category_swap_pairs_pair_unique")
      .on(t.fromCategoryId, t.toCategoryId, t.planId)
      .where((t) => sql`${t.mealSizeId} IS NULL`),
    unique("category_swap_pairs_pair_meal_size_unique")
      .on(t.fromCategoryId, t.toCategoryId, t.mealSizeId)
      .where((t) => sql`${t.mealSizeId} IS NOT NULL`),
    index("category_swap_pairs_meal_size_idx").on(t.mealSizeId),
    unique("category_swap_pairs_pair_null_plan_unique")
      .on(t.fromCategoryId, t.toCategoryId)
      .where((t) => sql`${t.planId} IS NULL AND ${t.mealSizeId} IS NULL`),
    index("category_swap_pairs_to_category_idx").on(t.toCategoryId),
    index("category_swap_pairs_plan_idx").on(t.planId),
  ],
);

export const categoryPlansDef = defineTable(
  "category_plans",
  {
    ...c.updatable("cpl"),
    publicId: c.alias("public_id", "id"),
    categoryId: c.ref("category_id"),
    planId: c.ref("plan_id"),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    unique("category_plans_category_plan_unique").on(t.categoryId, t.planId),
    index("category_plans_plan_idx").on(t.planId),
  ],
);

export const menuWeeksDef = defineTable(
  "menu_weeks",
  {
    ...c.updatable("mnw"),
    publicId: c.alias("public_id", "id"),
    weekStart: c.string("week_start", 10).notNull(),
    foodCategory: c.string("food_category", 255).notNull().default("tiffin"),
    status: c.string("status", 64).$type<(typeof menuWeekStatus.enumValues)[number]>().notNull().default("draft"),
    orderCutoff: c.time("order_cutoff").notNull(),
    releasedAt: c.time("released_at"),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    unique("menu_weeks_week_food_category_unique").on(t.weekStart, t.foodCategory),
    check("menu_weeks_status_enum", (t) => oneOf(t.status, menuWeekStatus.enumValues)),
  ],
);

export const menuItemsDef = defineTable(
  "menu_items",
  {
    ...c.updatable("mni"),
    publicId: c.alias("public_id", "id"),
    menuWeekId: c.ref("menu_week_id").notNull().references(() => menuWeeksDef.columns.id, { onDelete: "cascade" }),
    dayOfWeek: c.string("day_of_week", 64).$type<(typeof dayOfWeek.enumValues)[number]>().notNull(),
    categoryId: c.ref("category_id"),
    dishId: c.ref("dish_id").notNull().references(() => dishesDef.columns.id),
    isDefault: c.bool("is_default").notNull().default(false),
    position: c.int("position").notNull().default(0),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    unique("menu_items_unique").on(t.menuWeekId, t.dayOfWeek, t.categoryId, t.dishId),
    index("menu_items_dish_idx").on(t.dishId),
    index("menu_items_category_idx").on(t.categoryId),
    check("menu_items_dayOfWeek_enum", (t) => oneOf(t.dayOfWeek, dayOfWeek.enumValues)),
  ],
);

export const mealSelectionsDef = defineTable(
  "meal_selections",
  {
    ...c.updatable("msl"),
    publicId: c.alias("public_id", "id"),
    orderId: c.ref("order_id").notNull().references(() => ordersDef.columns.id, { onDelete: "cascade" }),
    menuWeekId: c.ref("menu_week_id").notNull().references(() => menuWeeksDef.columns.id),
    dayOfWeek: c.string("day_of_week", 64).$type<(typeof dayOfWeek.enumValues)[number]>().notNull(),
    categoryId: c.ref("category_id"),
    personIndex: c.int("person_index").notNull(),
    pickIndex: c.int("pick_index").notNull().default(1),
    dishId: c.ref("dish_id").notNull().references(() => dishesDef.columns.id),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    unique("meal_selections_unique").on(t.orderId, t.menuWeekId, t.dayOfWeek, t.categoryId, t.personIndex, t.pickIndex),
    index("meal_selections_menu_week_idx").on(t.menuWeekId),
    index("meal_selections_category_idx").on(t.categoryId),
    index("meal_selections_dish_idx").on(t.dishId),
    check("meal_selections_dayOfWeek_enum", (t) => oneOf(t.dayOfWeek, dayOfWeek.enumValues)),
  ],
);

export const customMealPricingDef = defineTable(
  "custom_meal_pricing",
  {
    ...c.updatable("cmp"),
    publicId: c.alias("public_id", "id"),
    categoryId: c.ref("category_id"),
    planId: c.ref("plan_id").notNull().references(() => plansDef.columns.id, { onDelete: "cascade" }),
    pricePerTu: c.decimal("price_per_tu", 2).notNull(),
    maxTu: c.decimal("max_tu", 2),
    active: c.bool("active").notNull().default(true),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    unique("custom_meal_pricing_category_plan_unique").on(t.categoryId, t.planId),
    index("custom_meal_pricing_plan_idx").on(t.planId),
  ],
);

export const menuSideDefaultsDef = defineTable(
  "menu_side_defaults",
  {
    ...c.updatable("msd"),
    publicId: c.alias("public_id", "id"),
    categoryId: c.ref("category_id"),
    role: c.string("role", 64).$type<(typeof mealItemRole.enumValues)[number]>().notNull(),
    sourceCategoryId: c.ref("source_category_id"),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    unique("menu_side_defaults_unique").on(t.categoryId, t.role),
    check("menu_side_defaults_role_enum", (t) => oneOf(t.role, mealItemRole.enumValues)),
  ],
);

export const menuDaySidesDef = defineTable(
  "menu_day_sides",
  {
    ...c.updatable("mds"),
    publicId: c.alias("public_id", "id"),
    menuWeekId: c.ref("menu_week_id").notNull().references(() => menuWeeksDef.columns.id, { onDelete: "cascade" }),
    dayOfWeek: c.string("day_of_week", 64).$type<(typeof dayOfWeek.enumValues)[number]>().notNull(),
    categoryId: c.ref("category_id"),
    role: c.string("role", 64).$type<(typeof mealItemRole.enumValues)[number]>().notNull(),
    sourceCategoryId: c.ref("source_category_id").references(() => dishCategoriesDef.columns.id, { onDelete: "cascade" }),
    dishId: c.ref("dish_id").references(() => dishesDef.columns.id, { onDelete: "cascade" }),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    unique("menu_day_sides_unique").on(t.menuWeekId, t.dayOfWeek, t.categoryId, t.role),
    check("menu_day_sides_one_source", (t) => sql`(${t.sourceCategoryId} is null) <> (${t.dishId} is null)`),
    check("menu_day_sides_dayOfWeek_enum", (t) => oneOf(t.dayOfWeek, dayOfWeek.enumValues)),
    check("menu_day_sides_role_enum", (t) => oneOf(t.role, mealItemRole.enumValues)),
  ],
);

export const tuUnitType = { enumValues: ["weight", "count"] as const };
export const menuWeekStatus = { enumValues: ["draft", "ready", "released"] as const };
export const dayOfWeek = { enumValues: WEEK_DAYS };
