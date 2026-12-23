import { z } from "zod";
import { createValidatedIdRoute } from "@foundry/routes";
import { manualContactSchema } from "@relay/engine";
import { addContactListMembers } from "@/lib/wire/campaign-routes.d1";
import { requirePermission } from "@/lib/auth/guards.d1";
const bodySchema = z.object({ contacts: z.array(manualContactSchema).min(1) });

export const POST = createValidatedIdRoute(
  bodySchema,
  (id, body) => addContactListMembers(id, body.contacts),
  { guard: () => requirePermission({ notification: ["write"] }) },
);
