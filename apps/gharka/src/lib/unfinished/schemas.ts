import { z } from "zod";

export const draftListSchema = z.object({ page: z.coerce.number().int().min(1).default(1) });
export const draftIdSchema = z.object({ id: z.string().min(1).max(64) });
