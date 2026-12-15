import { z } from "zod";

export const updateMealTimeSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().trim().min(1).max(64),
  icon: z.string().trim().max(32).nullable(),
  sortOrder: z.number().int().min(0).max(1000),
  active: z.boolean(),
  main: z.boolean(),
  // A ratio: 1.2 is 120% of the meal's price. Stored x100.
  multiplier: z.number().min(0.1).max(5),
});
export type UpdateMealTimeInput = z.infer<typeof updateMealTimeSchema>;

export const createMealTimeSchema = updateMealTimeSchema.omit({ id: true });
export type CreateMealTimeInput = z.infer<typeof createMealTimeSchema>;

const aed = z.number().min(0).max(1000);
export const saveCostsSchema = z.object({ packagingPerDay: aed, deliveryPerDay: aed, labourPerDay: aed });
export type SaveCostsInput = z.infer<typeof saveCostsSchema>;

export const saveMenuCycleSchema = z.object({ cycleStart: z.iso.date(), menuCycleDays: z.number().int().min(1) });
export type SaveMenuCycleInput = z.infer<typeof saveMenuCycleSchema>;

const fewest = z.number().int().min(1).max(8);
// 0 main meals: a pick may be snacks only.
const fewestMain = z.number().int().min(0).max(8);
export const savePickRuleSchema = z.object({ minMeals: fewest, minMain: fewestMain }).refine((r) => r.minMain <= r.minMeals);
export type SavePickRuleInput = z.infer<typeof savePickRuleSchema>;
