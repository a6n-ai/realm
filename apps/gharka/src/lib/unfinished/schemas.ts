import { z } from "zod";

export const draftListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  q: z.string().trim().max(100).optional(),
  plan: z.string().max(100).optional(),
  who: z.enum(["customer", "visitor"]).optional().catch(undefined),
});
export const draftIdSchema = z.object({ id: z.string().min(1).max(64) });
