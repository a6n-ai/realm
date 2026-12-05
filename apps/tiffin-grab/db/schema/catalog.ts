import { MEAL_ITEM_ROLES, MEAL_TIERS, MON_FRI, PLAN_TYPES } from "./enums";
import { updatableColumns } from "@foundry/database";
import type { FileDetail } from "@foundry/storage/model";
import { sql } from "drizzle-orm";
import { bigint, boolean, index, integer, jsonb, numeric, pgEnum, pgTable, text, uniqueIndex, check } from "drizzle-orm/pg-core";
import { organization } from "./organizations";

export const mealTier = pgEnum("meal_tier", MEAL_TIERS);
export const planType = pgEnum("plan_type", PLAN_TYPES);
// Which of a meal's items of one category this is: the 1st is the main, the 2nd and 3rd
// are sides. A side can follow another category on the day's menu (menu_side_defaults).
export const mealItemRole = pgEnum("meal_item_role", MEAL_ITEM_ROLES);

// Staff-editable food categories. Rows refer to one by `key` (soft ref, no DB FK), like dishes.category.
// `template` is the built-in kind whose behaviour it borrows: week start day, site, theme.
export const foodCategories = pgTable("food_categories", {
  ...updatableColumns("fct"),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  image: jsonb("image").$type<FileDetail>(),
  template: planType("template").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
  // Units a week a customer may order; empty means the template's default (app-wide for days ordering).
  minUnitsPerWeek: integer("min_units_per_week"),
  maxUnitsPerWeek: integer("max_units_per_week"),
  baseDeliveryCharge: numeric("base_delivery_charge", { precision: 10, scale: 2 }),
  // Client-scoping — see dishes.organizationId for the pattern.
  organizationId: text("organization_id").references(() => organization.id),
}, (t) => [
  check("food_categories_min_units_positive", sql`${t.minUnitsPerWeek} >= 1`),
  check("food_categories_max_units_positive", sql`${t.maxUnitsPerWeek} >= 1`),
  check("food_categories_delivery_charge_positive", sql`${t.baseDeliveryCharge} >= 0`),
]);

export const plans = pgTable("plans", {
  ...updatableColumns("pln"),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  // Soft ref to food_categories.key. Written by planService, never typed in.
  foodCategory: text("food_category").notNull().default("tiffin"),
  // The category's template, copied by planService on every write.
  planType: planType("plan_type").notNull().default("tiffin"),
  allowedStartDays: text("allowed_start_days").array().notNull().default([...MON_FRI]),
  // Display only. A dish shows the tags of the plans it is attached to, which is
  // what replaced the old veg/non-veg dot. Both are admin-set and rendered
  // verbatim — the code never reads them to decide anything, so renaming a plan
  // or adding a new one needs no code change.
  tagLabel: text("tag_label"),
  tagColor: text("tag_color"),
  active: boolean("active").notNull().default(true),
  // Client-scoping — see dishes.organizationId for the pattern.
  organizationId: text("organization_id").references(() => organization.id),
});

// A dish belongs to exactly one plan — paneer and chicken are separate dishes
// under the same "sabzi" category, one on veg, one on non-veg. Diet is decided
// entirely by which plan a dish is on, not by a diet column or a many-to-many
// dish_plans join (dropped — it let one dish claim to be both veg and non-veg
// at once, which made swap eligibility undecidable per dish).
export const dishes = pgTable("dishes", {
  ...updatableColumns("dsh"),
  name: text("name").notNull(),
  description: text("description"),
  image: jsonb("image").$type<FileDetail>(),
  // Soft ref to dish_categories.key (no DB FK — dish category keys are globally unique).
  // Nullable for back-compat: a null-category dish may be placed in any slot.
  category: text("category"),
  planId: bigint("plan_id", { mode: "bigint" }).notNull().references(() => plans.id),
  active: boolean("active").notNull().default(true),
  // Client-scoping — null = shared across the whole app, set = one org's own
  // catalog item. See db/schema/organizations.ts + orders.organizationId.
  organizationId: text("organization_id").references(() => organization.id),
  // Globally unique, not per-plan: a dish shared across plans (Aloo Gobi on veg
  // AND non-veg) is two rows, so the name alone must disambiguate them for the
  // admin UI — "Aloo Gobi (Veg)" / "Aloo Gobi (Non-Veg)", not two identical rows.
}, (t) => [
  uniqueIndex("dishes_name_unique").on(t.name),
  index("dishes_plan_idx").on(t.planId),
]);

export const mealSizes = pgTable("meal_sizes", {
  ...updatableColumns("msz"),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  // Scopes a meal size to exactly one plan; the subscribe wizard hides plans with no sizes.
  planId: bigint("plan_id", { mode: "bigint" }).notNull().references(() => plans.id),
  tier: mealTier("tier").notNull(),
  components: jsonb("components").$type<string[]>().notNull().default([]),
  kcalMin: integer("kcal_min").notNull(),
  kcalMax: integer("kcal_max").notNull(),
  proteinG: integer("protein_g"),
  carbsG: integer("carbs_g"),
  fatG: integer("fat_g"),
  basePrice: numeric("base_price", { precision: 10, scale: 2 }).notNull(),
  // Internal cost per tiffin for margin/COGS. Admin Catalog only — never sent in the
  // public/customer catalog snapshot.
  costPrice: numeric("cost_price", { precision: 10, scale: 2 }),
  trial: boolean("trial").notNull().default(false),
  // Days this size can be eaten and delivered on (e.g. non-veg only, while Tue/Thu are veg-only). Null or
  // empty = every day. Enforced by allowedDaysError/frequencyFits (lib/deliveries/schedule/delivery-days.ts).
  allowedDays: text("allowed_days").array(),
  active: boolean("active").notNull().default(true),
  // Hidden per-composition size staff build for a customer (spec 2026-09-28-custom-meal).
  // Never listed in the wizard; priced live from custom_meal_pricing by the catalog loader.
  custom: boolean("custom").notNull().default(false),
  // Canonical "<category>:<planKey>:<tu>|..." (lib/custom-meal/composition.ts) so one
  // composition is one row, shared by every customer on it.
  compositionKey: text("composition_key"),
  // Free-form per-integration settings, one key per integration. `google` holds the Merchant Center
  // listing attributes an admin changed (lib/google/merchant/details.ts); absent keys keep their defaults.
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
  // Client-scoping — see dishes.organizationId for the pattern.
  organizationId: text("organization_id").references(() => organization.id),
}, (t) => [
  index("meal_sizes_plan_idx").on(t.planId),
  uniqueIndex("meal_sizes_composition_key_unique").on(t.compositionKey).where(sql`${t.custom}`),
]);

export const mealSizeItems = pgTable("meal_size_items", {
  ...updatableColumns("msi"),
  // NOT NULL (per M1): a mistyped meal_size_key in a seed subquery must fail the
  // insert loudly rather than silently insert an orphan row.
  mealSizeId: bigint("meal_size_id", { mode: "bigint" })
    .notNull()
    .references(() => mealSizes.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  // Soft ref to dish_categories.key (no DB FK — see M8/Constraint 7). NOT NULL: every
  // item belongs to a category so checkout can reduce items into per-category counts.
  category: text("category").notNull(),
  // Equal to the parent meal size's planId, stored explicitly so swap-eligible-dish
  // lookups (category + planId -> dishes.planId) don't need to join back through
  // mealSizes. This, not plans.restricted, is what determines dish diet now.
  planId: bigint("plan_id", { mode: "bigint" }).notNull().references(() => plans.id),
  // Optional display override for the item label.
  label: text("label"),
  // Each row IS one dish pick — "2 units of a category" is 2 rows, not qty=2 on
  // one. Drives orders.categoryCounts (count of rows per category) and
  // mealSelections.pickIndex (Nth row in sortOrder within the category).
  // Portion size of ONE pick, in tiffin units (TU) — the shared currency swaps move
  // between categories. A category's dishCategories.tuUnitSize/tuUnitLabel converts
  // this into a human amount ("6 roti", "12oz") via lib/menu/format-tu.ts.
  tuAmount: numeric("tu_amount", { precision: 6, scale: 2 }).notNull().default("1"),
  // Cap on this category's TU total once swaps stack more of it in. Null = uncapped
  // (bounded only by the meal size's overall composition). Checked at swap-apply time.
  maxTuAmount: numeric("max_tu_amount", { precision: 6, scale: 2 }),
  sortOrder: integer("sort_order").notNull().default(0),
  role: mealItemRole("role").notNull().default("main"),
}, (t) => [
  index("meal_size_items_meal_size_idx").on(t.mealSizeId),
  index("meal_size_items_plan_idx").on(t.planId),
]);

export const addons = pgTable("addons", {
  ...updatableColumns("adn"),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  // Soft ref to dish_categories.key (mirrors dishes.category): the row this add-on
  // adds to every tiffin. Never part of the meal or its swaps.
  category: text("category").notNull(),
  // The plan whose menu the add-on's dish comes from in edit meal and the menu
  // builder ("Veg Sabzi" is always a veg sabzi), never the order's plan.
  planId: bigint("plan_id", { mode: "bigint" }).notNull().references(() => plans.id),
  // Plans tried after plan_id, in priority order, on a day whose menu has no dish of plan_id
  // in this category (a non-veg sabzi add-on on a veg-only Tuesday -> [veg]). No FK on arrays.
  fallbackPlanIds: bigint("fallback_plan_ids", { mode: "bigint" }).array().notNull().default(sql`'{}'::bigint[]`),
  pricePerTiffin: numeric("price_per_tiffin", { precision: 10, scale: 2 }).notNull(),
  // Portion of one add-on row, in the category's TU (same unit as meal_size_items.tu_amount).
  tuAmount: numeric("tu_amount", { precision: 6, scale: 2 }).notNull().default("1"),
  // Admin-set ceiling on how many of this add-on one order may carry (e.g. 5x
  // Extra Roti). Enforced server-side in buildPricingCatalog, not just the wizard.
  maxQty: integer("max_qty").notNull().default(5),
  active: boolean("active").notNull().default(true),
  // Client-scoping — see dishes.organizationId for the pattern.
  organizationId: text("organization_id").references(() => organization.id),
});

export const deliveryFrequencies = pgTable("delivery_frequencies", {
  ...updatableColumns("frq"),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  daysPerWeek: integer("days_per_week").notNull(),
  // The frequency's delivery days, DayOfWeek strings ("mon".."sun"). The admin form requires at least one;
  // lib/deliveries/schedule/delivery-days.ts keeps a fallback for "5_day"/"mwf" only so very old rows still read.
  weekdays: text("weekdays").array(),
  // Soft ref to food_categories.key; see deliveryOptionFits.
  foodCategory: text("food_category").notNull().default("tiffin"),
  active: boolean("active").notNull().default(true),
  // Client-scoping — see dishes.organizationId for the pattern.
  organizationId: text("organization_id").references(() => organization.id),
});

export const durationPackages = pgTable("duration_packages", {
  ...updatableColumns("dur"),
  weeks: integer("weeks").notNull().unique(),
  // Pause allowance for subscriptions on this package. null = fall back to the app-level default.
  maxPauses: integer("max_pauses"),
  maxPauseDaysTotal: integer("max_pause_days_total"),
  maxPauseStretchDays: integer("max_pause_stretch_days"),
  active: boolean("active").notNull().default(true),
  // Client-scoping — see dishes.organizationId for the pattern.
  organizationId: text("organization_id").references(() => organization.id),
});

