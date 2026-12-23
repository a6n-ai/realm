import { z } from "zod";
import { imageRef } from "../files/schemas";
import { sizeKeySchema } from "../portion-sizes/schemas";
import { BADGE_COLORS, BADGE_TEXT_MAX } from "./plan-badge";

const id = z.string().min(1).max(64);
const planKey = z.string().min(1).max(32);

// name, description, planId and tier keep their stored value when left out; an empty description clears it.
export const updateMealSizeSchema = z.object({
  id,
  name: z.string().trim().min(1).max(128).optional(),
  description: z.string().trim().max(500).optional(),
  planId: id.optional(),
  tier: sizeKeySchema.optional(),
  priceAed: z.number().min(0.01).max(10_000),
  active: z.boolean(),
  // The size's whole item list: it replaces what is there.
  items: z.array(z.object({ category: z.string().min(1).max(32), gu: z.number().min(0.01).max(100) })).min(1).max(20),
});
export type UpdateMealSizeInput = z.infer<typeof updateMealSizeSchema>;

export const createMealSizeSchema = updateMealSizeSchema.omit({ id: true }).required({ name: true, planId: true, tier: true });
export type CreateMealSizeInput = z.infer<typeof createMealSizeSchema>;

export const createDishSchema = z.object({
  name: z.string().trim().min(1).max(128),
  category: z.string().min(1).max(32),
  veg: z.boolean(),
  region: z.string().trim().max(32).optional(),
  description: z.string().trim().max(2000).optional(),
  image: imageRef.optional(),
  // 0 or left out: no cycle day, so Fill week skips the dish. Checked against the cycle length on save.
  cycleDay: z.number().int().min(0).max(366).optional(),
});
export type CreateDishInput = z.infer<typeof createDishSchema>;

export const updateDishSchema = createDishSchema.extend({ id, active: z.boolean() });
export type UpdateDishInput = z.infer<typeof updateDishSchema>;

export const setActiveSchema = z.object({ kind: z.enum(["plan", "meal_size", "dish", "category", "ingredient"]), id, active: z.boolean() });
export type SetActiveInput = z.infer<typeof setActiveSchema>;

// The portion size keys a plan ticks.
const planSizesSchema = z
  .array(sizeKeySchema)
  .min(1)
  .refine((sizes) => new Set(sizes).size === sizes.length);
export const deletePlanSchema = z.object({ id });
export const updatePlanSchema = z.object({
  id,
  name: z.string().trim().min(1).max(64),
  description: z.string().trim().max(500).optional(),
  image: z.union([z.literal(""), imageRef]).optional(),
  // Empty text clears the badge; a badge without a colour is green.
  tagLabel: z.string().trim().max(BADGE_TEXT_MAX).optional(),
  tagColor: z.enum(BADGE_COLORS).optional(),
  sizes: planSizesSchema,
  // Left out: a new plan takes every category, a saved one keeps its own.
  categoryKeys: z.array(z.string().min(1).max(32)).min(1).max(20).optional(),
  // Meal time ids. Left out: a new plan takes the copied plan's (else every active one), a saved one keeps its own.
});
export type UpdatePlanInput = z.infer<typeof updatePlanSchema>;


export const createPlanSchema = updatePlanSchema.omit({ id: true }).extend({ vegOnly: z.boolean(), copyFromPlanId: id.optional() });
export type CreatePlanInput = z.infer<typeof createPlanSchema>;

export const updateCategorySchema = z.object({ id, label: z.string().trim().min(1).max(64), sortOrder: z.number().int().min(0).max(1000), servingsPerGu: z.number().min(0.01).max(100).optional(), mealTimeIds: z.array(id).min(1).max(8).optional(), planIds: z.array(id).max(50).optional() });
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export const createCategorySchema = z.object({ label: z.string().trim().min(1).max(64), servingsPerGu: z.number().min(0.01).max(100), mealTimeIds: z.array(id).min(1).max(8), planIds: z.array(id).max(50) });
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;

export const dishPlansSchema = z.object({ dishId: id, planKeys: z.array(planKey).max(20) });
export type DishPlansInput = z.infer<typeof dishPlansSchema>;

// The roles on the workbook's Recipe Lines sheet.
export const RECIPE_ROLES = ["B", "C", "F", "P", "V"] as const;
export type RecipeRole = (typeof RECIPE_ROLES)[number];

export const recipeSchema = z.object({
  dishId: id,
  planKey,
  // grams: the Medium grams of one serving.
  lines: z.array(z.object({ ingredientId: id, role: z.enum(RECIPE_ROLES), grams: z.number().min(0.1).max(5000) })).max(60),
});
export type RecipeInput = z.infer<typeof recipeSchema>;

export const recipeSourceSchema = z.object({ dishId: id, planKey });
export type RecipeSourceInput = z.infer<typeof recipeSourceSchema>;

// The last part of a public address: a dish's slug or a plan's key.
export const publicSlugSchema = z.object({ slug: z.string().min(1).max(160) });
// The address bar is read as JSON, so `?q=5` and `?veg=1` arrive as numbers.
export const dishSearchSchema = z.object({
  q: z.coerce.string().max(60).optional().catch(undefined),
  plan: z.string().max(32).optional().catch(undefined),
  meal: z.string().max(32).optional().catch(undefined),
  veg: z
    .union([z.literal(true), z.literal(1), z.literal("1")])
    .transform(() => true as const)
    .optional()
    .catch(undefined),
  // Page 1 is the address without a page, so it has one URL.
  page: z.coerce.number().int().min(2).max(1000).optional().catch(undefined),
});
export type DishSearch = z.infer<typeof dishSearchSchema>;
