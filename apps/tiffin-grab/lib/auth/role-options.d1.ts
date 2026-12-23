import type { Db } from "@/db/d1/client";
import { listCustomRoleNames } from "@/lib/services/organizations.service.d1";
import type { Visible } from "@/lib/tenant/org-scope.d1";
import { can, canAssignRole } from "./guards.d1";
import { getOrgAccess, getOrgAccessFor } from "./org-access.d1";
import { orgRoles } from "./permissions";
import { getSession } from "./session.d1";


/** The role pickers on D1: the same locking rules as the Postgres module, over the clients the viewer can see. */
export async function getRoleOptionsD1(db: Db, visible: Visible, organizationId: string | null): Promise<RoleOption[]> {
  const custom = organizationId ? await listCustomRoleNames(db, visible, organizationId) : [];
  return [...Object.keys(orgRoles), ...custom].map((value) => ({ value, label: value }));
}

/** Options for one org, locked where the add, role and owner guards would refuse the viewer. */
export async function getRoleChoicesForD1(db: Db, visible: Visible, organizationId: string): Promise<RoleChoice[]> {
  const access = await getOrgAccessFor(organizationId);
  const canGrantOwner = access.kind === "platform" || (access.kind === "member" && access.roles.includes(orgRoles.owner));
  return Promise.all(
    (await getRoleOptionsD1(db, visible, organizationId)).map(async (o) => {
      const ok = (o.value !== "owner" || canGrantOwner) && (await canAssignRole(organizationId, o.value));
      return ok ? o : { ...o, locked: true };
    }),
  );
}

/** Role options for the viewer's active org; locked when the viewer may not hand the role out (`owner`, or more than they hold). */
export async function getRoleChoicesD1(db: Db, visible: Visible): Promise<{ organizationId: string | null; options: RoleChoice[]; canInvite: boolean }> {
  const [session, access] = await Promise.all([getSession(), getOrgAccess()]);
  const organizationId = session?.session.activeOrganizationId ?? null;
  const canGrantOwner = access.kind === "platform" || (access.kind === "member" && access.roles.includes(orgRoles.owner));
  const options = await Promise.all(
    (await getRoleOptionsD1(db, visible, organizationId)).map(async (o) => {
      const locked = (o.value === "owner" && !canGrantOwner) || (!!organizationId && !(await canAssignRole(organizationId, o.value)));
      return locked ? { ...o, locked: true } : o;
    }),
  );
  return { organizationId, options, canInvite: await can({ invitation: ["create"], staff: ["invite"] }) };
}

export type RoleChoice = RoleOption & { locked?: boolean };

export type RoleOption = { value: string; label: string };
