import type { Visible } from "@/lib/tenant/org-scope";
import { resolveVisibleOrgIds } from "@foundry/auth";
import { userIdByPublicId } from "@/lib/identity/user-ids";
import { memberRoleIn } from "@/lib/auth/org-access";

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
  const userId = await userIdByPublicId(session.user.id);
  if (!userId) return [];
  const isMember = (await memberRoleIn(activeOrgId, userId)) != null;
  return resolveVisibleOrgIds({ platformRole, memberOrgIds: isMember ? [activeOrgId] : [] });
}
