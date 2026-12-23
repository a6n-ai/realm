import { resolveVisibleOrgIds } from "@foundry/auth";
import type { Visible } from "@/lib/tenant/org-scope.d1";
import { memberRoleIn } from "./org-access.d1";

// [] means "show nothing", never an unscoped query. super_admin gets "all".
export async function resolveSessionVisibleOrgIds(
  session: {
    user: { id: string; platformRole?: string | null };
    session?: { activeOrganizationId?: string | null };
  } | null,
): Promise<Visible> {
  if (!session) return [];
  const platformRole = session.user.platformRole ?? null;
  if (platformRole === "super_admin") return resolveVisibleOrgIds({ platformRole, memberOrgIds: [] });
  const activeOrgId = session.session?.activeOrganizationId;
  if (!activeOrgId) return [];
  const isMember = (await memberRoleIn(activeOrgId, session.user.id)) != null;
  return resolveVisibleOrgIds({ platformRole, memberOrgIds: isMember ? [activeOrgId] : [] });
}
