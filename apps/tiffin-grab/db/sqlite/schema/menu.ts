import { check, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sqliteEnum } from "../enum";
import { WEEK_DAYS } from "./enums";
import { updatableColumns } from "../columns";
import { sql } from "drizzle-orm";

import { dishes, mealItemRole, mealSizes, plans } from "./catalog";
import { orders } from "./orders";
import { organization } from "./organizations";

// A menu slot (sabzi, rice, protein). Which plans use it is categoryPlans membership; `key` is globally unique,
// so a shared slot is one row. tuUnitSize = natural units in one tiffin unit (TU), the currency of
// meal_size_items.tuAmount and swaps (8 for an 8oz category, 4 for roti, 1 for rice).
export const tuUnitType = sqliteEnum("tu_unit_type", ["weight", "count"]);

export const dishCategories = sqliteTable(
  "dish_categories",
  {
    ...updatableColumns("slt"),
    key: text("key").notNull(),
    label: text("label").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
    selectable: integer("selectable", { mode: "boolean" }).notNull().default(false),
    // A weekend dish: a meal size without one of these categories can't be eaten on Sat/Sun.
    weekend: integer("weekend", { mode: "boolean" }).notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    tuUnitType: tuUnitType("tu_unit_type").notNull().default("weight"),
    tuUnitSize: text("tu_unit_size").notNull().default("8"),
    tuUnitLabel: text("tu_unit_label").notNull().default("oz"),
    // Hard ceiling on how many picks of this category one tiffin may hold once swaps
    // stack more in — e.g. Curry = 1, so a non-veg subscriber can trade their curry for
    // sabzi/daal but never end up with two non-veg curries. Null = uncapped. Unlike
    // meal_size_items.maxTuAmount this still holds when the meal size has no row for
    // the category, which is exactly the state a swap-in creates.
    maxPicksPerTiffin: integer("max_picks_per_tiffin"),
    // Customer-facing tile icon, one of lib/catalog/category-icons.ts. Null = the built-in guess by key.
    icon: text("icon"),
    organizationId: text("organization_id").references(() => organization.id),
  },
  (t) => [uniqueIndex("dish_categories_key_unique").on(t.key)],
);

// Which (from, to) category pairs may swap. planId null = every plan (one row, not one per plan; see
// reachablePlanIdsForMealSize). The exchange is natural, 1 TU for 1 TU, unless exchangeOverrides says otherwise.
export const categorySwapPairs = sqliteTable(
  "category_swap_pairs",
  {
    ...updatableColumns("csp"),
    fromCategoryId: text("from_category_id")
      .notNull()
      .references(() => dishCategories.id, { onDelete: "cascade" }),
    toCategoryId: text("to_category_id")
      .notNull()
      .references(() => dishCategories.id, { onDelete: "cascade" }),
    // Null = all plans. Set = restricted to that one plan.
    planId: text("plan_id").references(() => plans.id, { onDelete: "cascade" }),
    organizationId: text("organization_id").references(() => organization.id),
    // Given portion -> received portion, in TU (see receiveTuFor in lib/menu/swap-rules.ts).
    exchangeOverrides: text("exchange_overrides", { mode: "json" }).$type<{ giveTu: number; receiveTu: number }[]>().notNull().default([]),
    // "Other amounts": a given portion with no override line uses the natural exchange (true), or
    // can't be swapped at all (false) — Roti <-> Rice, where the natural rate (1 rice = 4 roti) is too costly.
    naturalFallback: integer("natural_fallback", { mode: "boolean" }).notNull().default(true),
    // The pair may deliver a category this meal size has no row for: same unit only, sized by the given portion
    // or an override line.
    receivesMissing: integer("receives_missing", { mode: "boolean" }).notNull().default(false),
    // Narrower than planId; meal size > plan > all.
    mealSizeId: text("meal_size_id").references(() => mealSizes.id, { onDelete: "cascade" }),
  },
  (t) => [
    uniqueIndex("category_swap_pairs_pair_unique")
      .on(t.fromCategoryId, t.toCategoryId, t.planId)
      .where(sql`${t.mealSizeId} IS NULL`),
    uniqueIndex("category_swap_pairs_pair_meal_size_unique")
      .on(t.fromCategoryId, t.toCategoryId, t.mealSizeId)
      .where(sql`${t.mealSizeId} IS NOT NULL`),
    index("category_swap_pairs_meal_size_idx").on(t.mealSizeId),
    // Postgres treats NULL as distinct in a regular unique index, so the index
    // above would let in unlimited duplicate null-plan rows for the same pair —
    // this partial index is what actually enforces "at most one all-plans rule".
    uniqueIndex("category_swap_pairs_pair_null_plan_unique")
      .on(t.fromCategoryId, t.toCategoryId)
      .where(sql`${t.planId} IS NULL AND ${t.mealSizeId} IS NULL`),
    index("category_swap_pairs_to_category_idx").on(t.toCategoryId),
    index("category_swap_pairs_plan_idx").on(t.planId),
  ],
);

/** Which plans a menu slot belongs to. Category stays many-to-many across plans
 * (e.g. Sabzi lives on both veg and non-veg). */
export const categoryPlans = sqliteTable(
  "category_plans",
  {
    ...updatableColumns("cpl"),
    categoryId: text("category_id")
      .notNull()
      .references(() => dishCategories.id, { onDelete: "cascade" }),
    planId: text("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    organizationId: text("organization_id").references(() => organization.id),
  },
  (t) => [
    uniqueIndex("category_plans_category_plan_unique").on(t.categoryId, t.planId),
    index("category_plans_plan_idx").on(t.planId),
  ],
);

// draft   — the admin's working copy; content is editable, invisible to the public.
// ready   — saved and content-frozen for review; still not on the website.
// released — live and orderable. Editing one requires an explicit amend, because live
//            orders already hold meal_selections against its items.
export const menuWeekStatus = sqliteEnum("menu_week_status", ["draft", "ready", "released"]);
export const dayOfWeek = sqliteEnum("day_of_week", WEEK_DAYS);

/**
 * One menu week per (week_start, food_category). Within a category, plan membership alone decides what each
 * subscriber is offered.
 */
export const menuWeeks = sqliteTable(
  "menu_weeks",
  {
    ...updatableColumns("mnw"),
    weekStart: text("week_start").notNull(),
    foodCategory: text("food_category").notNull().default("tiffin"),
    status: menuWeekStatus("status").notNull().default("draft"),
    orderCutoff: integer("order_cutoff").notNull(),
    releasedAt: integer("released_at"),
    organizationId: text("organization_id").references(() => organization.id),
  },
  (t) => [uniqueIndex("menu_weeks_week_food_category_unique").on(t.weekStart, t.foodCategory)],
);

export const menuItems = sqliteTable(
  "menu_items",
  {
    ...updatableColumns("mni"),
    menuWeekId: text("menu_week_id").notNull().references(() => menuWeeks.id, { onDelete: "cascade" }),
    dayOfWeek: dayOfWeek("day_of_week").notNull(),
    // RESTRICT: dishCategories.delete() soft-deletes via `enabled`, so a hard delete of a category on a menu must fail.
    categoryId: text("category_id")
      .notNull()
      .references(() => dishCategories.id, { onDelete: "restrict" }),
    dishId: text("dish_id").notNull().references(() => dishes.id),
    isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
    position: integer("position").notNull().default(0),
    organizationId: text("organization_id").references(() => organization.id),
  },
  (t) => [
    uniqueIndex("menu_items_unique").on(t.menuWeekId, t.dayOfWeek, t.categoryId, t.dishId),
    index("menu_items_dish_idx").on(t.dishId),
    index("menu_items_category_idx").on(t.categoryId),
  ],
);

export const mealSelections = sqliteTable(
  "meal_selections",
  {
    ...updatableColumns("msl"),
    orderId: text("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    menuWeekId: text("menu_week_id").notNull().references(() => menuWeeks.id),
    dayOfWeek: dayOfWeek("day_of_week").notNull(),
    categoryId: text("category_id")
      .notNull()
      .references(() => dishCategories.id, { onDelete: "restrict" }),
    personIndex: integer("person_index").notNull(),
    pickIndex: integer("pick_index").notNull().default(1),
    dishId: text("dish_id").notNull().references(() => dishes.id),
    organizationId: text("organization_id").references(() => organization.id),
  },
  (t) => [
    uniqueIndex("meal_selections_unique").on(
      t.orderId,
      t.menuWeekId,
      t.dayOfWeek,
      t.categoryId,
      t.personIndex,
      t.pickIndex,
    ),
    index("meal_selections_menu_week_idx").on(t.menuWeekId),
    index("meal_selections_category_idx").on(t.categoryId),
    index("meal_selections_dish_idx").on(t.dishId),
  ],
);

// Per-TU price of one category on one plan (diet) inside a custom meal. A row
// existing and active = that category × diet may be put in a custom meal.
export const customMealPricing = sqliteTable(
  "custom_meal_pricing",
  {
    ...updatableColumns("cmp"),
    categoryId: text("category_id")
      .notNull()
      .references(() => dishCategories.id, { onDelete: "cascade" }),
    planId: text("plan_id").notNull().references(() => plans.id, { onDelete: "cascade" }),
    pricePerTu: text("price_per_tu").notNull(),
    // Cap on this category × plan's TU total per tiffin. Null = uncapped.
    maxTu: text("max_tu"),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    organizationId: text("organization_id").references(() => organization.id),
  },
  (t) => [
    uniqueIndex("custom_meal_pricing_category_plan_unique").on(t.categoryId, t.planId),
    index("custom_meal_pricing_plan_idx").on(t.planId),
  ],
);

// A side item (meal_size_items.role side_1/side_2) of one category can take its dish from
// another category on the day's menu: "sabzi side_1 -> daal" packs the day's dal as the 8oz
// side of a 5 Item thali while its 12oz main stays the day's sabzi. The standing rule lives
// here; menuDaySides overrides it for one menu day.
export const menuSideDefaults = sqliteTable(
  "menu_side_defaults",
  {
    ...updatableColumns("msd"),
    categoryId: text("category_id")
      .notNull()
      .references(() => dishCategories.id, { onDelete: "cascade" }),
    role: mealItemRole("role").notNull(),
    sourceCategoryId: text("source_category_id")
      .notNull()
      .references(() => dishCategories.id, { onDelete: "cascade" }),
    organizationId: text("organization_id").references(() => organization.id),
  },
  (t) => [uniqueIndex("menu_side_defaults_unique").on(t.categoryId, t.role)],
);

// One menu day's side: another category's dish of that day, or one specific dish.
export const menuDaySides = sqliteTable(
  "menu_day_sides",
  {
    ...updatableColumns("mds"),
    menuWeekId: text("menu_week_id").notNull().references(() => menuWeeks.id, { onDelete: "cascade" }),
    dayOfWeek: dayOfWeek("day_of_week").notNull(),
    categoryId: text("category_id")
      .notNull()
      .references(() => dishCategories.id, { onDelete: "cascade" }),
    role: mealItemRole("role").notNull(),
    sourceCategoryId: text("source_category_id").references(() => dishCategories.id, { onDelete: "cascade" }),
    dishId: text("dish_id").references(() => dishes.id, { onDelete: "cascade" }),
    organizationId: text("organization_id").references(() => organization.id),
  },
  (t) => [
    uniqueIndex("menu_day_sides_unique").on(t.menuWeekId, t.dayOfWeek, t.categoryId, t.role),
    check("menu_day_sides_one_source", sql`(${t.sourceCategoryId} is null) <> (${t.dishId} is null)`),
  ],
);
