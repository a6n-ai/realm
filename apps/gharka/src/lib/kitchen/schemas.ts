import { z } from "zod";

export const tierSchema = z.enum(["S", "M", "L"]);
export const daySchema = z.object({ day: z.number().int().min(1).max(14), tier: tierSchema });
export const dishCodeSchema = z.object({ code: z.string().trim().min(1).max(32), tier: tierSchema });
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

// URL search params for the kitchen pages.
export const kitchenSearch = z.object({ day: z.coerce.number().int().min(1).max(14).catch(1), tier: tierSchema.catch("M") });

// `from` is set by the Dishes list, so the dish page can lead back to it.
export const dishSearch = kitchenSearch.extend({ from: z.literal("dishes").optional().catch(undefined) });

export const publicMenuSchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });
