import { z } from "zod";

export const tierSchema = z.enum(["S", "M", "L"]);
export const daySchema = z.object({ day: z.number().int().min(1).max(14), tier: tierSchema });
export const dishCodeSchema = z.object({ code: z.string().trim().min(1).max(32), tier: tierSchema });
export const updateIngredientSchema = z.object({
  id: z.string().min(1).max(64),
  buyAedPerKg: z.number().min(0).max(10_000),
  yieldPct: z.number().gt(0).max(1000),
});

// URL search params for the kitchen pages.
export const kitchenSearch = z.object({ day: z.coerce.number().int().min(1).max(14).catch(1), tier: tierSchema.catch("M") });

export const publicMenuSchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });
