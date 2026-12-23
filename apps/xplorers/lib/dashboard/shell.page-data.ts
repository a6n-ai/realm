import type { RoleValue } from "@foundry/commons";
import { grantedKeys } from "@/lib/auth/nav-permissions";
import { getAppClock } from "@/lib/services/app-settings.service";
import { getMemberOrganizations } from "@/lib/services/organizations.service";

type Session = { user: { id: string; email: string; role: RoleValue }; session: { activeOrganizationId?: string | null } };

/** Reaches the browser whole, so it carries only what the shell shows. Grant keys drive the nav; nothing else is gated. */
export async function dashboardShellData(session: Session, user: { name: string | null }) {
  const [organizations, { timezone }] = await Promise.all([getMemberOrganizations(session), getAppClock()]);
  return {
    user: { email: session.user.email, name: user.name, role: session.user.role },
    granted: grantedKeys(session.user.role),
    organizations,
    activeOrganizationId: session.session.activeOrganizationId ?? null,
    timezone,
  };
}
