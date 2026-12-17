import { db } from "@/db/d1/client";
import { can, canIn } from "@/lib/auth/guards.d1";
import { effectivePermissions, getOrgAccess } from "@/lib/auth/org-access.d1";
import { getRoleChoicesD1, getRoleChoicesForD1 } from "@/lib/auth/role-options.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import * as org from "@/lib/services/organization.page-data.d1";
/** Organization page-data with the same names and arguments as the Postgres page-data file, bound to the signed-in staff member and the Worker's D1 database. */
const canManageOrg = (orgId: string) => canIn(orgId, { member: ["update"] });
async function viewer() {
  const session = await getSession();
  return { session, visible: await resolveSessionVisibleOrgIds(session) };
}
async function actor() {
  const { session, visible } = await viewer();
  return { userId: session?.user.id ?? "", visible, activeOrgId: session?.session.activeOrganizationId ?? null };
}
export const organizationFrame = async () => org.organizationFrame(await can({ ac: ["read"] }));
export const organizationOverviewData = async () => org.organizationOverviewData(db, (await viewer()).visible, canManageOrg);
export const clientsPageData = async (search: { sort?: string; dir?: string }) => org.clientsPageData(db, (await viewer()).visible, search, canManageOrg);
export const clientPageData = async (id: string) => {
  const { session, visible } = await viewer();
  const [canManage, roleOptions] = await Promise.all([canManageOrg(id), getRoleChoicesForD1(db, visible, id)]);
  return org.clientPageData(db, visible, id, { selfUserId: session?.user.id ?? "", roleOptions, canManage });
};
export const memberPageHref = async (userId: string) => {
  const { session, visible } = await viewer();
  return org.memberPageHref(db, visible, session?.session.activeOrganizationId, userId);
};
export const peoplePageData = async (sp: Record<string, string | undefined>) => {
  const a = await actor();
  const { options, canInvite } = await getRoleChoicesD1(db, a.visible);
  return org.peoplePageData(db, a, sp, { options, canInvite });
};
export const personPageData = async (memberId: string) => {
  const a = await actor();
  const [{ options }, canUpdateMember, canCreateRole, access] = await Promise.all([getRoleChoicesD1(db, a.visible), can({ member: ["update"] }), can({ ac: ["create"] }), getOrgAccess()]);
  return org.personPageData(db, a, memberId, {
    canUpdateMember,
    canCreateRole,
    options,
    grantable: effectivePermissions(access),
    canManageOrg,
    roleChoicesFor: (orgId) => getRoleChoicesForD1(db, a.visible, orgId),
  });
};
export const rolesPageData = async () => {
  const { session, visible } = await viewer();
  const [access, canCreate, canUpdate, canDelete, canManageMembers] = await Promise.all([getOrgAccess(), can({ ac: ["create"] }), can({ ac: ["update"] }), can({ ac: ["delete"] }), can({ member: ["update"] })]);
  return org.rolesPageData(db, visible, session?.session.activeOrganizationId, { grantable: effectivePermissions(access), canCreate, canUpdate, canDelete, canManageMembers });
};
