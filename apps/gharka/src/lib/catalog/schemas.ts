import { z } from "zod";

const id = z.string().min(1).max(64);
const planKey = z.string().min(1).max(32);

export const updateMealSizeSchema = z.object({
  id,
  priceAed: z.number().min(0.01).max(10_000),
  active: z.boolean(),
  // GU per item; items left out keep their amount.
  items: z.array(z.object({ id, gu: z.number().min(0.01).max(100) })).max(20),
});
export type UpdateMealSizeInput = z.infer<typeof updateMealSizeSchema>;

export const createDishSchema = z.object({
  name: z.string().trim().min(1).max(128),
  category: z.string().min(1).max(32),
  veg: z.boolean(),
  region: z.string().trim().max(32).optional(),
  description: z.string().trim().max(2000).optional(),
  image: z.url({ protocol: /^https$/ }).max(2000).optional(),
});
export type CreateDishInput = z.infer<typeof createDishSchema>;

export const updateDishSchema = createDishSchema.extend({ id, active: z.boolean() });
export type UpdateDishInput = z.infer<typeof updateDishSchema>;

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
