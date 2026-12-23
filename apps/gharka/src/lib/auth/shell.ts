import { getDb } from "../../db/client";
import type { Env } from "../../env";
import { canGrant, listOrgRoles, resolveMembership } from "./membership";
import type { Permission } from "./permissions";
import { getSession, type SessionUser } from "./session";

export { landingFor, safeRedirect } from "./redirect";

export type Shell = {
  user: SessionUser;
  organization: { id: string; name: string } | null;
  role: string | null;
  permissions: Permission[];
  /** Roles this person may hand out in the active organisation (invite and role pickers). */
  grantableRoles: { name: string; builtIn: boolean }[];
};

export async function loadShell(env: Env, headers: Headers): Promise<Shell | null> {
  const user = await getSession(env, headers);
  if (!user) return null;
  const db = getDb(env);
  const m = await resolveMembership(db, user.id, user.activeOrganizationId);
  return {
    user,
    organization: m ? { id: m.organizationId, name: m.organizationName } : null,
    role: m?.role ?? null,
    permissions: m?.permissions ?? [],
    grantableRoles: m
      ? (await listOrgRoles(db, m.organizationId)).filter((r) => canGrant(m.permissions, r.permissions)).map((r) => ({ name: r.name, builtIn: r.builtIn }))
      : [],
  };
}
