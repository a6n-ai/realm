import { MEAL_ITEM_ROLES, MEAL_TIERS, PLAN_TYPES } from "@/db/schema/enums";
import { WEEK_DAYS } from "@/lib/deliveries/schedule/delivery-days";
import { z } from "zod";
import { CATEGORY_ICONS, CATEGORY_ICON_LABELS } from "@/lib/catalog/category-icons";
import { DEFAULT_MEAL_STYLE } from "@/lib/catalog/meal-styles";
import { PLAN_TYPE_LABEL } from "@/lib/catalog/plan-type";
import { DAY_NAME } from "@/lib/dates/weekdays";

export type FieldType = "text" | "number" | "csv" | "select" | "multiselect" | "date" | "boolean" | "color" | "categoryCounts" | "composition" | "image" | "planPrices";

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  options?: string[];
  optionsSource?: "weekdays" | "categories" | "plans" | "discount-targets" | "food-categories" | "meal-styles" | "diet-plans";
  optionLabels?: Record<string, string>;
  // Options depend on another field's value (EditorExtras.scopedOptions); empty until that field is set.
  scopedBy?: string;
  unit?: string;
  help?: string;
  optional?: boolean;
  /** Form value shown when the stored value is null (e.g. Indian = null plan_type). */
  nullValue?: string;
  // multiselect: the click order is a priority; pills show their rank.
  ordered?: boolean;
  readOnlyOnEdit?: boolean;
  /** When the row has a value in `field`, another page owns this setting: `label` shows in place of the value. */
  managedBy?: { field: string; label: string };
  pills?: boolean;
  /** Not stored on the row: the food category of the plan(s) in this field. Table, filter and a read-only form line only; the server derives it. */
  derivedFrom?: string;
  tableHidden?: boolean;
  /** Shown in the form only while another field has this value. */
  showWhen?: { field: string; value: string };
  // A header renders before the first field of each new section; fields with none lead, unlabeled.
  section?: string;
}

export interface ResourceDef {
  key: string;
  label: string;
  singular: string;
  schema: z.ZodObject<z.ZodRawShape>;
  fields: FieldDef[];
  keyed: boolean;
  // Boolean column that carries the retire/restore status. Defaults to "active";
  // dish_categories uses "enabled" instead (no `active` column).
  statusField?: string;
  note?: string;
  wideDialog?: boolean;
  discountKind?: "delivery" | "duration" | "meal_size";
  // Staff-only data (never on the website): no website preview, no generic description.
  internal?: boolean;
}

export const WEEKDAY_LABELS: Record<string, string> = DAY_NAME;
const ENUM_LABELS: Record<string, string> = {
  ...PLAN_TYPE_LABEL, budget: "Budget", medium: "Medium", premium: "Premium",
  veg: "Veg", nonveg: "Non-veg", both: "Both",
};

export const STYLE_TEMPLATE_LABEL = { plans: "1 · Meal plans", weekly: "2 · Meals a week" };

export function slug(name: string): string {
  return name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

// Underscores allowed: seeded keys use them and the key is re-validated on every edit save, so a hyphen-only regex
// blocks any edit.
const key = z.string().trim().regex(/^[a-z0-9_-]+$/, "lowercase letters, numbers, underscores and hyphens only");
const name = z.string().trim().min(1, "Name is required");
const active = z.boolean().optional();

// z.coerce.number() turns a blank input ("") into 0 before .optional() / .nullable() apply, so blanks are removed
// first.
const reqNum = <T extends z.ZodTypeAny>(inner: T) => z.preprocess((v) => (v === "" ? undefined : v), inner);
const optNum = <T extends z.ZodTypeAny>(inner: T) =>
  z.preprocess((v) => (v === "" || v == null ? null : v), inner.nullable().optional());

const foodCategoriesSchema = z.object({
  key, name,
  description: z.string().trim().optional().nullable(),
  template: z.enum(PLAN_TYPES),
  // Blank = the template's default (or the app-wide limit for days ordering).
  minUnitsPerWeek: optNum(z.coerce.number().int().min(1)),
  maxUnitsPerWeek: optNum(z.coerce.number().int().min(1)),
  // Blank = the shared delivery charge; 0 = free.
  baseDeliveryCharge: optNum(z.coerce.number().min(0).transform((n) => n.toFixed(2))),
  sortOrder: reqNum(z.coerce.number().int().min(0).optional()),
  active,
});

const plansSchema = z.object({
  key, name,
  description: z.string().trim().optional().nullable(),
  // Soft ref to food_categories.key; planService validates it and copies the template to plan_type.
  foodCategory: z.string().trim().min(1, "Pick a food category"),
  // Never typed in: planService writes the category's template here after validating foodCategory.
  planType: z.enum(PLAN_TYPES).optional(),
  // Display tag shown against dishes on this plan. Rendered verbatim — no code
  // reads it to decide anything.
  tagLabel: z.string().trim().max(24).optional().nullable(),
  // Optional: the form posts "" when left blank, which must mean "no colour", not a bad hex.
  tagColor: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Pick a colour").optional().nullable()),
  allowedStartDays: z.array(z.enum(WEEK_DAYS)).default([]),
  active,
});

// An item is a category, named by its label server-side (free text spelled one slot three ways). Each row is one dish
// pick: two units are two rows.
const compositionItem = z.object({
  category: z.string().trim().min(1, "Pick a category"),
  planId: z.string().trim().min(1, "Plan is required"),
  // Portion size of ONE pick, in tiffin units (TU) — the shared currency swaps move
  // between categories. See lib/menu/format-tu.ts for how this renders to the kitchen.
  tuAmount: reqNum(z.coerce.number().positive().default(1).transform((n) => n.toFixed(2))),
  maxTuAmount: optNum(z.coerce.number().positive().transform((n) => n.toFixed(2))),
  // main = the category's main pick; side_1/side_2 take the day's side dish (Menus → side defaults).
  role: z.enum(MEAL_ITEM_ROLES).default("main"),
});

const mealStylesSchema = z.object({
  key, name,
  description: z.string().trim().optional().nullable(),
  icon: z.preprocess((v) => (v === "" || v == null ? null : v), z.enum(CATEGORY_ICONS).nullable().optional()),
  deliveryDays: z.array(z.enum(WEEK_DAYS)).optional(),
  template: z.enum(["plans", "weekly"]).optional(),
  // The five below belong to a weekly section (meal-style-sections.d1.ts), not to the meal_styles row.
  prices: z.record(z.string(), optNum(z.coerce.number().min(0).max(1000).transform((n) => n || null))).optional(),
  minUnitsPerWeek: optNum(z.coerce.number().int().min(1).max(99)),
  maxUnitsPerWeek: optNum(z.coerce.number().int().min(1).max(99)),
  // unitCount adds a plain "s", so a word that takes another ending ("dish", "curry") would read wrong.
  unitLabel: z.preprocess(
    (v) => (typeof v === "string" ? v.trim().toLowerCase() || null : v),
    z.string().max(20, "Keep it under 20 letters").regex(/^[a-z]+( [a-z]+)*$/, "Use letters only")
      .refine((w) => !/([sxz]|[cs]h|[^aeiou]y)$/.test(w), "Use the singular of a word that just takes an s, like bowl").nullable().optional(),
  ),
  maxWeeksPerDelivery: optNum(z.coerce.number().int().min(1).max(12)),
  sortOrder: reqNum(z.coerce.number().int().min(0).optional()),
  active,
});

const mealSizesSchema = z.object({
  key, name,
  description: z.string().trim().optional().nullable(),
  tier: z.enum(MEAL_TIERS),
  // Plan dropdown value is the plan publicId/key; the service resolves it to
  // plans.id on write (mirrors menu.service). `components` is derived from `items` on save.
  planId: z.string().trim().min(1, "Plan is required"),
  // Soft ref to meal_styles.key, checked on write; blank = Tiffins.
  mealStyle: z.preprocess((v) => (v === "" || v == null ? null : v), z.string().trim().nullable().optional()),
  items: z.array(compositionItem).default([]),
  kcalMin: reqNum(z.coerce.number().int().nonnegative()),
  kcalMax: reqNum(z.coerce.number().int().nonnegative()),
  proteinG: optNum(z.coerce.number().int().nonnegative()),
  carbsG: optNum(z.coerce.number().int().nonnegative()),
  fatG: optNum(z.coerce.number().int().nonnegative()),
  basePrice: reqNum(z.coerce.number().nonnegative()),
  // Internal cost per meal; optional so existing sizes and customs can stay blank.
  costPrice: optNum(z.coerce.number().nonnegative()),
  trial: z.boolean().optional(),
  // Days this size is made on (e.g. non-veg only, Tue/Thu veg-only). Empty = every day.
  allowedDays: z.array(z.enum(WEEK_DAYS)).optional(),
  active,
});

const deliveryFrequenciesSchema = z.object({
  key, name,
  daysPerWeek: reqNum(z.coerce.number().int().min(1).max(7).optional()),
  // Every frequency names its delivery days: the catalog is the one source of which days it means, and a meal
  // size limited to some days only offers frequencies whose days all fit (frequencyFits).
  weekdays: z.array(z.enum(WEEK_DAYS)).min(1, "Pick at least one delivery day"),
  foodCategory: z.string().trim().min(1, "Pick a food category"),
  active,
}).transform((v) => ({ ...v, daysPerWeek: v.weekdays?.length ?? v.daysPerWeek }));

const durationPackagesSchema = z.object({
  weeks: reqNum(z.coerce.number().int().positive()),
  // Per-package pause-limit overrides; null (blank) falls back to the app-wide default.
  maxPauses: optNum(z.coerce.number().int().nonnegative()),
  maxPauseDaysTotal: optNum(z.coerce.number().int().nonnegative()),
  maxPauseStretchDays: optNum(z.coerce.number().int().nonnegative()),
  active,
});

const blankToNull = (v: unknown) => (v === "" || v === "all" || v == null ? null : v);
const isoDate = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date");

// Blank key is derived from name by the service. targetId is a delivery_frequencies /
// duration_packages / meal_sizes publicId (resolved + checked against kind server-side); blank/"all" = every row.
// amount (flat $) is meal_size only — the service enforces that, since a refined schema can't be .partial()'d.
const discountsSchema = z.object({
  key: z.preprocess((v) => (v === "" || v == null ? undefined : v), key.optional()),
  name,
  kind: z.enum(["delivery", "duration", "meal_size", "waiver_delivery", "waiver_base", "waiver_strategy", "waiver_tax"]),
  // A discount belongs to one food category, so one category's rows never price another's.
  foodCategory: z.string().trim().min(1, "Pick a food category"),
  targetId: z.preprocess(blankToNull, z.string().trim().nullable().optional()),
  percent: reqNum(z.coerce.number().min(0, "Min 0%").max(100, "Max 100%").transform((n) => n.toFixed(2))),
  amount: z.preprocess(blankToNull, z.coerce.number().positive("Must be more than $0").transform((n) => n.toFixed(2)).nullable().optional()),
  minWeeks: optNum(z.coerce.number().int().positive()),
  minEatingDays: optNum(z.coerce.number().int().min(1).max(7, "Max 7 days")),
  minTiffins: optNum(z.coerce.number().int().min(1)),
  startsAt: z.preprocess(blankToNull, isoDate.nullable().optional()),
  endsAt: z.preprocess(blankToNull, isoDate.nullable().optional()),
  active,
});

const addonsSchema = z.object({
  key, name,
  // Soft ref to dish_categories.key (like dishes.category): the add-on is offered
  // for any meal size carrying that category. Never part of the meal or its swaps.
  category: z.string().trim().min(1, "Pick a category"),
  // Plan public_id: the menu the add-on's dish is picked from in edit meal, independent of the order's plan.
  planId: z.string().trim().min(1, "Pick a plan"),
  // Plan public_ids tried in this order when the day's menu has no planId dish in the category.
  fallbackPlanIds: z.array(z.string().trim().min(1)).default([]),
  // Same TU unit as meal-size items: one qty = one row of this portion in every tiffin.
  tuAmount: reqNum(z.coerce.number().positive().default(1).transform((n) => n.toFixed(2))),
  pricePerTiffin: reqNum(z.coerce.number().nonnegative()),
  maxQty: reqNum(z.coerce.number().int().positive().default(5)),
  active,
});

// Blank costs would silently save as $0 without reqNum, so a missing rate is rejected instead.
const costRatesSchema = z.object({
  category: z.string().trim().min(1, "Pick a category"),
  planId: z.string().trim().optional(),
  tu: optNum(z.coerce.number().positive().transform((n) => n.toFixed(2))),
  costBase: reqNum(z.coerce.number().nonnegative()),
  costPerTu: reqNum(z.coerce.number().nonnegative()),
  active,
});

// Select controls serialize "no choice" as "" (see emptyForm/rowToForm); coerce a
// blank category back to null so the optional soft ref round-trips cleanly.
const optCategory = z.preprocess(
  (v) => (v === "" || v == null ? null : v),
  z.string().trim().min(1).nullable().optional(),
);

// FileDetail as /api/files/upload returns it; the url is what the public site renders.
const fileDetail = z.object({
  id: z.string().optional(),
  name: z.string(),
  fileName: z.string(),
  type: z.string().optional(),
  isDirectory: z.boolean(),
  size: z.number(),
  filePath: z.string(),
  url: z.string().optional(),
  createdDate: z.number().optional(),
  lastModifiedTime: z.number().optional(),
});

const grams = z.coerce.number().nonnegative().max(300, "Max 300 g").transform((n) => n.toFixed(1));

const dishesSchema = z.object({
  name,
  description: z.string().trim().optional().nullable(),
  // Plan public_id. A dish belongs to exactly one plan, so a swap can tell veg from non-veg.
  planId: z.string().trim().min(1, "Plan is required"),
  // Soft ref to dish_categories.key; nullable so an uncategorized dish stays placeable in any menu slot.
  category: optCategory,
  image: fileDetail.nullable().optional(),
  // Per 100 g, except Health dishes, which are per meal: the caps allow a whole meal.
  kcalPer100g: optNum(z.coerce.number().int().nonnegative().max(2000, "Max 2000 kcal")),
  proteinG: optNum(grams),
  carbsG: optNum(grams),
  fatG: optNum(grams),
  fibreG: optNum(grams),
  active,
});

// dish_categories' status column is `enabled`. `key` is globally unique: a slot shared by several plans is one row
// attached to each.
const dishCategoriesSchema = z.object({
  key,
  label: name,
  planIds: z.array(z.string()).min(1, "Pick at least one plan"),
  selectable: z.boolean().default(false),
  weekend: z.boolean().default(false),
  sortOrder: reqNum(z.coerce.number().int().nonnegative().default(0)),
  // How this category converts into the shared tiffin unit (TU) — see db/schema/menu.ts.
  tuUnitType: z.enum(["weight", "count"]).default("weight"),
  tuUnitSize: reqNum(z.coerce.number().positive().default(8).transform((n) => n.toFixed(2))),
  tuUnitLabel: z.string().trim().min(1, "Unit label is required").default("oz"),
  // Blank = uncapped. Curry = 1 is what keeps a non-veg tiffin to one non-veg curry.
  maxPicksPerTiffin: optNum(z.coerce.number().int().positive()),
  // Blank = the built-in guess by key.
  icon: z.preprocess((v) => (v === "" || v == null ? null : v), z.enum(CATEGORY_ICONS).nullable().optional()),
});

export const RESOURCES: Record<string, ResourceDef> = {
  "food-categories": {
    key: "food-categories", label: "Food categories", singular: "food category", keyed: true, schema: foodCategoriesSchema,
    fields: [
      { key: "key", label: "Key", type: "text", readOnlyOnEdit: true },
      { key: "name", label: "Name", type: "text" },
      { key: "template", label: "Template", type: "select", options: [...PLAN_TYPES], optionLabels: PLAN_TYPE_LABEL, readOnlyOnEdit: true, managedBy: { field: "mealStyle", label: "Managed in Meal styles" }, help: "Sets the week start day, site, theme and sender this category borrows. Can't change once added." },
      { key: "minUnitsPerWeek", label: "Min a week", type: "number", optional: true, tableHidden: true, help: "Blank uses the template default (Health 2) or the app-wide minimum." },
      { key: "maxUnitsPerWeek", label: "Max a week", type: "number", optional: true, tableHidden: true, help: "Blank uses the template default (Health 14) or the app-wide maximum." },
      { key: "baseDeliveryCharge", label: "Base delivery charge", type: "number", unit: "$", optional: true, tableHidden: true, help: "0 is free. Blank uses the shared charge." },
      { key: "description", label: "Description", type: "text", optional: true, tableHidden: true },
      { key: "sortOrder", label: "Sort order", type: "number", tableHidden: true },
    ],
    note: "Keep a new category inactive until its kitchen sheets ship.",
  },
  dishes: {
    key: "dishes", label: "Dishes", singular: "dish", keyed: false, schema: dishesSchema,
    fields: [
      { key: "name", label: "Name", type: "text" },
      { key: "planId", label: "Plan", type: "select", optionsSource: "plans" },
      { key: "foodCategory", label: "Food category", type: "select", optionsSource: "food-categories", derivedFrom: "planId" },
      { key: "category", label: "Category", type: "select", optionsSource: "categories", optional: true, scopedBy: "planId" },
      { key: "description", label: "Description", type: "text", optional: true, tableHidden: true },
      { key: "image", label: "Photo", type: "image", optional: true },
      { key: "kcalPer100g", label: "kcal", type: "number", optional: true, section: "Nutrition (per 100 g; Health: per meal)" },
      { key: "proteinG", label: "Protein g", type: "number", optional: true, section: "Nutrition (per 100 g; Health: per meal)" },
      { key: "carbsG", label: "Carbs g", type: "number", optional: true, section: "Nutrition (per 100 g; Health: per meal)" },
      { key: "fatG", label: "Fat g", type: "number", optional: true, section: "Nutrition (per 100 g; Health: per meal)" },
      { key: "fibreG", label: "Fibre g", type: "number", optional: true, section: "Nutrition (per 100 g; Health: per meal)" },
    ],
  },
  "dish-categories": {
    key: "dish-categories", label: "Dish categories", singular: "category", keyed: true, schema: dishCategoriesSchema, statusField: "enabled",
    fields: [
      { key: "key", label: "Key", type: "text", readOnlyOnEdit: true },
      { key: "label", label: "Label", type: "text" },
      { key: "planIds", label: "Plans", type: "multiselect", optionsSource: "plans" },
      { key: "foodCategory", label: "Food category", type: "multiselect", optionsSource: "food-categories", derivedFrom: "planIds" },
      { key: "selectable", label: "Customer-selectable", type: "boolean" },
      { key: "weekend", label: "Weekend dish", type: "boolean" },
      { key: "sortOrder", label: "Sort order", type: "number", tableHidden: true },
      // Dialog only: on the table these scrolled the Actions column out of view.
      { key: "tuUnitType", label: "TU unit type", type: "select", options: ["weight", "count"], optionLabels: ENUM_LABELS, tableHidden: true },
      { key: "tuUnitSize", label: "Natural units per TU", type: "number", tableHidden: true },
      { key: "tuUnitLabel", label: "Unit label", type: "text", tableHidden: true },
      { key: "maxPicksPerTiffin", label: "Max picks per tiffin", type: "number", optional: true, tableHidden: true },
      { key: "icon", label: "Icon", type: "select", options: [...CATEGORY_ICONS], optionLabels: CATEGORY_ICON_LABELS, optional: true, tableHidden: true },
    ],
  },
  plans: {
    key: "plans", label: "Plans", singular: "plan", keyed: true, schema: plansSchema,
    fields: [
      { key: "key", label: "Key", type: "text", readOnlyOnEdit: true },
      { key: "name", label: "Name", type: "text" },
      { key: "description", label: "Description", type: "text", optional: true, tableHidden: true },
      { key: "foodCategory", label: "Food category", type: "select", pills: true, optionsSource: "food-categories" },
      { key: "tagLabel", label: "Tag", type: "text", optional: true, tableHidden: true },
      { key: "tagColor", label: "Tag colour", type: "color", optional: true, tableHidden: true },
      { key: "allowedStartDays", label: "Allowed start days", type: "multiselect", optionsSource: "weekdays", optionLabels: WEEKDAY_LABELS, tableHidden: true },
    ],
  },
  "meal-styles": {
    key: "meal-styles", label: "Meal styles", singular: "meal style", keyed: true, schema: mealStylesSchema,
    note: "Shown under Veg / Non-Veg on the subscribe page, once a style has something to sell. Retiring a style takes all its sizes off sale. Tiffins is built in: add a style named Tiffins to rename or reorder it.",
    fields: [
      { key: "key", label: "Key", type: "text", readOnlyOnEdit: true },
      { key: "name", label: "Name", type: "text" },
      { key: "description", label: "Description", type: "text", optional: true },
      { key: "icon", label: "Icon", type: "select", options: [...CATEGORY_ICONS], optionLabels: CATEGORY_ICON_LABELS, optional: true },
      { key: "template", label: "Template", type: "select", pills: true, options: ["plans", "weekly"], optionLabels: STYLE_TEMPLATE_LABEL, nullValue: "plans", help: "1 shows meal size cards, like Tiffins. 2 asks how many a week, then the customer picks from this section's own weekly menu, like Health. Can't change once the style has orders." },
      { key: "prices", label: "Price each", type: "planPrices", optionsSource: "diet-plans", unit: "$", tableHidden: true, showWhen: { field: "template", value: "weekly" }, help: "Leave one blank to not sell it there. The section shows on the website once its first menu is released." },
      { key: "minUnitsPerWeek", label: "Min a week", type: "number", optional: true, tableHidden: true, showWhen: { field: "template", value: "weekly" }, help: "Blank is 2." },
      { key: "maxUnitsPerWeek", label: "Max a week", type: "number", optional: true, tableHidden: true, showWhen: { field: "template", value: "weekly" }, help: "Blank is 14." },
      { key: "unitLabel", label: "Unit name", type: "text", optional: true, tableHidden: true, showWhen: { field: "template", value: "weekly" }, help: "What one is called, like bowl. Blank uses the style's name." },
      { key: "maxWeeksPerDelivery", label: "Max weeks per delivery", type: "number", optional: true, tableHidden: true, showWhen: { field: "template", value: "weekly" }, help: "How many weeks of meals one delivery can hold when customers move them. Blank is 2." },
      { key: "deliveryDays", label: "Delivery days", type: "multiselect", optionsSource: "weekdays", optionLabels: WEEKDAY_LABELS, optional: true, help: "Template 2 needs one or two. In template 1, only for a style with its own days, like bowls on Sunday: each delivery brings the meals until the next one. Leave empty for the usual delivery options." },
      { key: "sortOrder", label: "Sort order", type: "number", help: "Lowest first." },
    ],
  },
  "meal-sizes": {
    key: "meal-sizes", label: "Meal sizes", singular: "meal size", keyed: true, wideDialog: true, discountKind: "meal_size", schema: mealSizesSchema,
    fields: [
      { key: "key", label: "Key", type: "text", readOnlyOnEdit: true, tableHidden: true, section: "Basics" },
      { key: "name", label: "Name", type: "text", section: "Basics" },
      { key: "planId", label: "Plan", type: "select", optionsSource: "plans", section: "Basics" },
      { key: "foodCategory", label: "Food category", type: "select", optionsSource: "food-categories", derivedFrom: "planId" , section: "Basics" },
      { key: "mealStyle", label: "Meal style", type: "select", optionsSource: "meal-styles", nullValue: DEFAULT_MEAL_STYLE, section: "Basics", help: "Tiffins, bowls, paranthas. Managed in Meal styles." },
      { key: "tier", label: "Tier", type: "select", options: [...MEAL_TIERS], optionLabels: ENUM_LABELS, section: "Basics" },
      { key: "description", label: "Description", type: "text", optional: true, tableHidden: true, section: "Basics" },
      { key: "items", label: "Composition", type: "composition", optionsSource: "categories", tableHidden: true, section: "Composition" },
      { key: "kcalMin", label: "kcal min", type: "number", unit: "kcal", tableHidden: true, section: "Nutrition" },
      { key: "kcalMax", label: "kcal max", type: "number", unit: "kcal", tableHidden: true, section: "Nutrition" },
      { key: "proteinG", label: "Protein", type: "number", unit: "g", optional: true, tableHidden: true, section: "Nutrition" },
      { key: "carbsG", label: "Carbs", type: "number", unit: "g", optional: true, tableHidden: true, section: "Nutrition" },
      { key: "fatG", label: "Fat", type: "number", unit: "g", optional: true, tableHidden: true, section: "Nutrition" },
      { key: "basePrice", label: "Base price", type: "number", unit: "$", section: "Pricing" },
      { key: "costPrice", label: "Cost price", type: "number", unit: "$", optional: true, tableHidden: true, section: "Pricing", help: "Internal cost per meal. Not shown on the website." },
      { key: "trial", label: "Trial", type: "boolean", tableHidden: true, section: "Basics", help: "Customers order this from the trial page. Length and send days are on the Trial tab." },
      { key: "allowedDays", label: "Allowed days", type: "multiselect", optionsSource: "weekdays", optionLabels: WEEKDAY_LABELS, optional: true, tableHidden: true, section: "Basics", help: "Days this meal is made on. Customers can only pick these days and frequencies that deliver on them. Leave empty for every day." },
    ],
    note: "Discounts are managed in Discounts",
  },
  "delivery-frequencies": {
    key: "delivery-frequencies", label: "Delivery frequencies", singular: "delivery frequency", keyed: true, discountKind: "delivery", schema: deliveryFrequenciesSchema as unknown as z.ZodObject,
    fields: [
      { key: "key", label: "Key", type: "text", readOnlyOnEdit: true },
      { key: "name", label: "Name", type: "text" },
      { key: "weekdays", label: "Delivery days", type: "multiselect", optionsSource: "weekdays", optionLabels: WEEKDAY_LABELS },
      { key: "foodCategory", label: "Food category", type: "select", pills: true, optionsSource: "food-categories" },
    ],
    note: "Discounts are managed in Discounts",
  },
  "duration-packages": {
    key: "duration-packages", label: "Duration packages", singular: "duration package", keyed: false, discountKind: "duration", schema: durationPackagesSchema,
    fields: [
      { key: "weeks", label: "Weeks", type: "number" },
      { key: "maxPauses", label: "Max pauses (blank = app default)", type: "number", optional: true, tableHidden: true },
      { key: "maxPauseDaysTotal", label: "Max pause days total (blank = app default)", type: "number", optional: true, tableHidden: true },
      { key: "maxPauseStretchDays", label: "Max pause stretch days (blank = app default)", type: "number", optional: true, tableHidden: true },
    ],
    note: "Discounts are managed in Discounts",
  },
  discounts: {
    key: "discounts", label: "Discounts", singular: "discount", keyed: true, schema: discountsSchema,
    fields: [
      { key: "key", label: "Key", type: "text", readOnlyOnEdit: true, optional: true, tableHidden: true },
      { key: "name", label: "Name", type: "text" },
      { key: "kind", label: "Applies to", type: "select", options: ["delivery", "duration", "meal_size", "waiver_delivery", "waiver_base", "waiver_strategy", "waiver_tax"], optionLabels: { delivery: "Delivery frequency", duration: "Duration package", meal_size: "Meal size", waiver_delivery: "Waive all delivery fees", waiver_base: "Waive base delivery charge", waiver_strategy: "Waive a strategy fee", waiver_tax: "Cover the tax" } },
      { key: "foodCategory", label: "Food category", type: "select", optionsSource: "food-categories" },
      { key: "targetId", label: "Target", type: "select", optionsSource: "discount-targets" },
      { key: "percent", label: "Percent", type: "number", unit: "%" },
      { key: "amount", label: "Flat $ off", type: "number", unit: "$", optional: true, help: "Meal sizes only; leave percent at 0" },
      { key: "minWeeks", label: "Min weeks", type: "number", optional: true, help: "Only applies to orders of at least this many weeks", tableHidden: true },
      { key: "minEatingDays", label: "Min eating days", type: "number", optional: true, help: "Delivery only. Applies when the customer eats at least this many days a week; the highest tier reached wins", tableHidden: true },
      { key: "minTiffins", label: "Min units in the plan", type: "number", optional: true, help: "Delivery or plan length only. Applies when the plan holds at least this many tiffins or meals in total; the highest tier reached wins.", tableHidden: true },
      { key: "startsAt", label: "Starts", type: "date", optional: true, tableHidden: true },
      { key: "endsAt", label: "Ends", type: "date", optional: true },
    ],
  },
  addons: {
    key: "addons", label: "Add-ons", singular: "add-on", keyed: true, schema: addonsSchema,
    fields: [
      { key: "key", label: "Key", type: "text", readOnlyOnEdit: true },
      { key: "name", label: "Name", type: "text" },
      { key: "category", label: "Category", type: "select", optionsSource: "categories", help: "The dish category this add-on adds a row of in every tiffin." },
      { key: "planId", label: "Dish from plan", type: "select", optionsSource: "plans", help: "The menu this add-on's dish is picked from in edit meal (Veg Sabzi → veg), whatever the order's plan." },
      { key: "foodCategory", label: "Food category", type: "select", optionsSource: "food-categories", derivedFrom: "planId" },
      { key: "fallbackPlanIds", label: "Then try plans", type: "multiselect", ordered: true, optionsSource: "plans", optional: true, tableHidden: true, help: "Used in this order, only on a day with no dish from the plan above (Non-Veg Sabzi → Veg on a veg-only day). Tap in priority order." },
      { key: "tuAmount", label: "Portion (TU)", type: "number", help: "One row's portion, in the same TU as meal-size items. Each qty adds one such row to every tiffin.", tableHidden: true },
      { key: "pricePerTiffin", label: "Price / tiffin", type: "number", unit: "$", help: "Charged per tiffin for each qty." },
      { key: "maxQty", label: "Max qty per tiffin", type: "number", tableHidden: true },
    ],
  },
  "cost-rates": {
    key: "cost-rates", label: "Cost rates", singular: "cost rate", keyed: false, internal: true, schema: costRatesSchema,
    note: "Cost of one item = cost per pick + cost per TU × its size in TU. A plan-specific rate beats the all-plans one, and a rate for one portion size beats the any-size one. Staff only, never shown on the website.",
    fields: [
      { key: "category", label: "Category", type: "select", optionsSource: "categories" },
      { key: "planId", label: "Plan", type: "select", optionsSource: "plans", optional: true, help: "Blank = every plan" },
      { key: "tu", label: "Only this size (TU)", type: "number", optional: true, help: "Blank = every size. To price one size on its own, enter it here, put its price in Cost per pick and 0 in Cost per TU." },
      { key: "costBase", label: "Cost per pick", type: "number", unit: "$" },
      { key: "costPerTu", label: "Cost per TU", type: "number", unit: "$", help: "1 TU = the category's natural units per TU, e.g. 8oz or 4 roti" },
    ],
  },
};

// Resources with no index card: their editors are tabs of a sibling page.
const FOLDED_INTO_TAB = new Set(["dish-categories", "addons", "duration-packages"]);
const GROUP_LABELS: Record<string, string> = {
  dishes: "Dishes & Categories",
  "delivery-frequencies": "Delivery settings",
};
export function catalogIndexEntries(): ResourceDef[] {
  return Object.values(RESOURCES)
    .filter((r) => !FOLDED_INTO_TAB.has(r.key))
    .map((r) => (GROUP_LABELS[r.key] ? { ...r, label: GROUP_LABELS[r.key] } : r));
}

const ARRAY_TYPES = new Set<FieldType>(["csv", "multiselect"]);

export function rowToForm(def: ResourceDef, row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of def.fields) {
    const v = row[f.key];
    if (ARRAY_TYPES.has(f.type)) out[f.key] = Array.isArray(v) ? v : [];
    else if (f.type === "composition") out[f.key] = Array.isArray(v) ? v : [];
    else if (f.type === "boolean") out[f.key] = Boolean(v);
    else if (f.type === "image") out[f.key] = v && typeof v === "object" ? v : null;
    else if (f.type === "categoryCounts" || f.type === "planPrices") out[f.key] = v && typeof v === "object" ? v : {};
    else out[f.key] = v == null ? (f.nullValue ?? "") : String(v);
  }
  return out;
}

export function emptyForm(def: ResourceDef): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of def.fields) {
    if (ARRAY_TYPES.has(f.type)) out[f.key] = [];
    else if (f.type === "composition") out[f.key] = [];
    else if (f.type === "boolean") out[f.key] = false;
    else if (f.type === "image") out[f.key] = null;
    else if (f.type === "categoryCounts" || f.type === "planPrices") out[f.key] = {};
    else out[f.key] = f.nullValue ?? "";
  }
  return out;
}

/** Synthetic sort column that maps to `active`. */
export const STATUS_SORT_KEY = "status";

/** Arrays (csv/multiselect) and images carry no meaningful sort; the first visible column always does. */
const SORTABLE_FIELD_TYPES = new Set<FieldType>(["text", "number", "select", "date", "boolean"]);

export function sortableColumns(def: ResourceDef): string[] {
  const cols = def.fields.filter((f) => !f.tableHidden && f.key !== "key" && !f.derivedFrom);
  return [...cols.filter((f, i) => i === 0 || SORTABLE_FIELD_TYPES.has(f.type)).map((f) => f.key), STATUS_SORT_KEY];
}
