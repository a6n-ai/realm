import { createResourceRoute } from "@foundry/routes";
import { requireAdmin } from "@/lib/auth/guards";
import { discountsService } from "@/lib/services/discounts.service";

// The factory is typed for Postgres tables; it only calls the service, which runs on D1 as it is.
const service = discountsService as unknown as Parameters<typeof createResourceRoute>[0];

export const { GET, PUT, PATCH, DELETE } = createResourceRoute(service, { guard: () => requireAdmin() });
