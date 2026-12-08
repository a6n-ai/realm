import { z } from "zod";

export const saveDiscountSchema = z.object({
  id: z.string().min(1).optional(),
  label: z.string().trim().min(1).max(80),
  minDays: z.coerce.number().int().min(2).max(312),
  // Percent as staff type it (12.5); stored x100.
  percent: z.coerce.number().positive().max(50).multipleOf(0.01),
  active: z.boolean().default(true),
});
export type SaveDiscountInput = z.infer<typeof saveDiscountSchema>;
