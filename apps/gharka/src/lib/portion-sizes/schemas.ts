import { z } from "zod";

export const sizeKeySchema = z.string().regex(/^[a-z0-9_]{1,32}$/);

export const createPortionSizeSchema = z.object({
  name: z.string().trim().min(1).max(64),
  // A ratio: 0.85 is 85% of the recipe grams. Stored x100.
  scale: z.number().min(0.1).max(5).multipleOf(0.01),
  sortOrder: z.number().int().min(0),
  active: z.boolean(),
});
export type CreatePortionSizeInput = z.infer<typeof createPortionSizeSchema>;

export const updatePortionSizeSchema = createPortionSizeSchema.extend({ id: z.string() });
export type UpdatePortionSizeInput = z.infer<typeof updatePortionSizeSchema>;

export const deletePortionSizeSchema = z.object({ id: z.string() });
