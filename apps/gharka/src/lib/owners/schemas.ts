import { z } from "zod";
import { STRATEGIES } from "./assign";

export const scopeSchema = z.string().regex(/^(order|inquiry(:[a-z0-9-]{1,32})?)$/);
export const saveRuleSchema = z
  .object({
    scope: scopeSchema,
    strategy: z.enum(STRATEGIES),
    members: z.array(z.object({ userId: z.string().min(1), weight: z.coerce.number().int().min(1).max(100) })).max(50),
  })
  .refine((r) => r.strategy === "creator" || r.members.length > 0, { message: "Pick at least one person.", path: ["members"] });
export type SaveRuleInput = z.infer<typeof saveRuleSchema>;

export const scopeIdSchema = z.object({ scope: scopeSchema });
