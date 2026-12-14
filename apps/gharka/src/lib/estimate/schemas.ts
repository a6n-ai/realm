import { z } from "zod";
import { sizeKeySchema } from "../portion-sizes/schemas";

// Picks only: the server builds the link target, and never takes a path, a start date or a person.
export const estimateLinkSchema = z.object({
  plan: z.string().min(1).max(64),
  portion: sizeKeySchema,
  meals: z.string().max(200).regex(/^[a-z0-9_]+(,[a-z0-9_]+)*$/),
  freq: z.string().min(1).max(64).optional(),
  days: z.coerce.number().int().min(1).max(312),
});
export type EstimateChoices = z.infer<typeof estimateLinkSchema>;
