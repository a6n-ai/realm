import { cache } from "@/lib/runtime/request-cache";
import { headers } from "@/lib/web/headers";
import { unstable_rethrow } from "@/lib/web/navigation";
import { createGetSession } from "@foundry/auth/session";
import { ensureActiveOrganization } from "@foundry/auth";
import { isCustomerRole } from "@/lib/roles";
import { auth } from "./index";

// `auth` is read per call: lib/auth/index.ts reaches this module through a cycle, so it can still be unset at load.
const baseSession = createGetSession({
  auth: { api: { getSession: (ctx) => auth.api.getSession(ctx) } },
  headers,
  rethrow: unstable_rethrow,
});

// Staff sessions with no active org get their first membership activated. The id is merged into this request's
// session, which was read before the activation, so every guard and visibility check in it sees the org.
export const getSession = cache(async () => {
  const s = await baseSession();
  if (!s || s.session.activeOrganizationId || isCustomerRole(s.user.role)) return s;
  // A failed activation must not take sign-in or every staff page down: fall back to no active org
  // (the dashboard layout then shows /no-access) and retry on the next request.
  let activeOrganizationId: string | null = null;
  try {
    activeOrganizationId = await ensureActiveOrganization(auth.api, await headers());
  } catch (e) {
    console.error("[session] ensureActiveOrganization failed", e);
  }
  return activeOrganizationId ? { ...s, session: { ...s.session, activeOrganizationId } } : s;
});
