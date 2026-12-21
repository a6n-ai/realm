import { z } from "zod";
import { sizeKeySchema } from "../portion-sizes/schemas";

export const dishCodeSchema = z.object({ code: z.string().trim().min(1).max(32), tier: sizeKeySchema.optional() });
export const updateIngredientSchema = z.object({
  id: z.string().min(1).max(64),
  buyAedPerKg: z.number().min(0).max(10_000),
  yieldPct: z.number().gt(0).max(1000),
});

export const INGREDIENT_GROUPS = ["protein", "dairy", "fat", "carb", "veg", "spice", "sauce", "fruit", "sweet"] as const;
const macro = z.number().min(0).max(100);
export const ingredientSchema = z.object({
  name: z.string().trim().min(1).max(128),
  group: z.enum(INGREDIENT_GROUPS),
  veg: z.boolean(),
  // Per 100 g as served.
  per100g: z.object({ kcal: z.number().min(0).max(900), protein: macro, carbs: macro, fat: macro, fibre: macro }),
  buyAedPerKg: z.number().min(0).max(10_000),
  yieldPct: z.number().min(0.1).max(1000),
  menuWording: z.string().trim().max(128).optional(),
});
export type IngredientInput = z.infer<typeof ingredientSchema>;
export const editIngredientSchema = ingredientSchema.extend({ id: z.string().min(1).max(64) });

// URL search params for the week screen and the day list. No date means today.
export const kitchenSearch = z.object({ date: z.iso.date().optional().catch(undefined) });

// The Menu page: the calendar is the default view, one week at a time. An old `weeks` in a bookmarked URL is dropped by the parse.
export const MENU_VIEWS = ["calendar", "day"] as const;
export const menuSearch = kitchenSearch.extend({
  view: z.enum(MENU_VIEWS).optional().catch(undefined),
  plan: z.string().max(64).optional().catch(undefined),
});

// The day list's tabs; no view means the ordered meal plans table.
export const LABEL_VIEWS = ["orders", "kitchen"] as const;
export type LabelView = (typeof LABEL_VIEWS)[number];
export const LABEL_SORTS = ["slot", "customer", "area", "plan"] as const;
export type LabelSort = (typeof LABEL_SORTS)[number];
export const labelsSearch = kitchenSearch.extend({
  view: z.enum(LABEL_VIEWS).optional().catch(undefined),
  q: z.string().max(100).optional().catch(undefined),
  sort: z.enum(LABEL_SORTS).optional().catch(undefined),
});

// `from` is set by the Dishes list, `date` by the week screen, so the dish page can lead back. `plan` is the plan tab.
export const dishSearch = kitchenSearch.extend({
  tier: sizeKeySchema.optional().catch(undefined),
  from: z.literal("dishes").optional().catch(undefined),
  plan: z.string().max(64).optional().catch(undefined),
});

export const publicMenuSchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });
