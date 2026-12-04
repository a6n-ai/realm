import { desc, eq, inArray } from "drizzle-orm";
import { parseSort } from "@foundry/design-system/list-sort";
import { countPendingInvites, getInvitationsForOrgs } from "@/app/(dashboard)/dashboard/organization/invites/invites-query";
import { getMembersForOrgs } from "@/app/(dashboard)/dashboard/organization/members/members-query";
import type { ActivityItem } from "@/app/(dashboard)/dashboard/organization/overview/recent-activity";
import { db } from "@/db/client";
import { invitation, member, users } from "@/db/schema";
import { can, canIn } from "@/lib/auth/guards";
import { orgRoles } from "@/lib/auth/permissions";
import { getRoleChoicesFor } from "@/lib/auth/role-options";
import { getSession } from "@/lib/auth/session";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs";
import { requestNow } from "@/lib/dates/request-now";
import { summarizeAttention } from "@/lib/services/org-health";
import { loadOrgHealthRows } from "@/lib/services/org-health-query";
import { getOrganization, listFranchiseCities, listMembers, listOrganizations } from "@/lib/services/organizations.service";

// The Organization pages' data, shared by both apps. The page guard (member:update) stays in each app.
export async function organizationFrame() {
  return { canReadRoles: await can({ ac: ["read"] }) };
}

export async function organizationOverviewData() {
  const session = await getSession();
  const visible = await resolveSessionVisibleOrgIds(session);
  const allOrgs = await listOrganizations();
  const orgIds = visible === "all" ? allOrgs.map((o) => o.id) : visible;

  const franchises = allOrgs
    .filter((o) => o.parentOrganizationId && orgIds.includes(o.id))
    .map((o) => ({ id: o.id, name: o.name }));
  const [members, pendingInviteCount, recentInvites, recentMembers, health, allInvites, manageableFlags] = await Promise.all([
    getMembersForOrgs(orgIds),
    countPendingInvites(orgIds),
    orgIds.length === 0
      ? []
      : db
          .select({ email: invitation.email, createdAt: invitation.createdAt })
          .from(invitation)
          .where(inArray(invitation.organizationId, orgIds))
          .orderBy(desc(invitation.createdAt))
          .limit(10),
    orgIds.length === 0
      ? []
      : db
          .select({ name: users.name, email: users.email, createdAt: member.createdAt })
          .from(member)
          .innerJoin(users, eq(users.id, member.userId))
          .where(inArray(member.organizationId, orgIds))
          .orderBy(desc(member.createdAt))
          .limit(10),
    loadOrgHealthRows(orgIds),
    getInvitationsForOrgs(orgIds),
    Promise.all(franchises.map((f) => canIn(f.id, { member: ["update"] }))),
  ]);

  const attention = summarizeAttention({
    now: requestNow(),
    invites: allInvites,
    members: health.members,
    customRoles: health.customRoles,
    builtIns: Object.keys(orgRoles),
    franchises,
    manageable: new Set(franchises.filter((_, i) => manageableFlags[i]).map((f) => f.id)),
  });

  const activity: ActivityItem[] = [
    ...recentInvites.map((r) => ({ kind: "invited" as const, email: r.email, at: r.createdAt.toISOString() })),
    ...recentMembers.map((r) => ({ kind: "joined" as const, name: r.name, email: r.email, at: r.createdAt.toISOString() })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, 10);

  const clients = allOrgs
    .filter((o) => orgIds.includes(o.id))
    .map((o) => ({ isBrand: !o.parentOrganizationId, memberCount: o.memberCount }));

  // Ids and roles are all the figures need; names and contacts stay here.
  return { clients, staff: members.map((m) => ({ id: m.id, role: m.role })), pendingInvites: pendingInviteCount, attention, activity };
}

export type ClientListRow = { id: string; name: string; clientCode: string; parentName: string | null; memberCount: number; isBrand: boolean };

export async function clientsPageData(search: { sort?: string; dir?: string }) {
  const sort = parseSort(search, ["name", "clientCode", "memberCount"], {
    column: "name",
    dir: "asc",
  });

  const all = await listOrganizations();
  // Only clients where the caller may manage members; a franchise admin must not read the brand's roster.
  const allowed = await Promise.all(all.map((o) => canIn(o.id, { member: ["update"] })));
  const orgs = all.filter((_, i) => allowed[i]);
  const nameById = new Map(orgs.map((o) => [o.id, o.name]));

  const rows: ClientListRow[] = orgs.map((o) => ({
    id: o.id,
    name: o.name,
    clientCode: o.clientCode,
    parentName: o.parentOrganizationId ? (nameById.get(o.parentOrganizationId) ?? null) : null,
    memberCount: o.memberCount,
    isBrand: !o.parentOrganizationId,
  }));

  const dir = sort.dir === "asc" ? 1 : -1;
  rows.sort((a, b) => {
    const av = a[sort.column];
    const bv = b[sort.column];
    if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
    return String(av).localeCompare(String(bv)) * dir;
  });

  return { rows, sort };
}

/** One client and its staff, or null when the viewer may not manage it. */
export async function clientPageData(id: string) {
  if (!(await canIn(id, { member: ["update"] }))) return null;
  const org = await getOrganization(id);
  if (!org) return null;
  const [members, cities, parent, roleOptions, session] = await Promise.all([
    listMembers(id),
    listFranchiseCities(),
    org.parentOrganizationId ? getOrganization(org.parentOrganizationId) : null,
    getRoleChoicesFor(id),
    getSession(),
  ]);
  const { name, clientCode, region, city, address, latitude, longitude } = org;
  return {
    id,
    organization: { name, clientCode, region, city, address, latitude, longitude },
    isBrand: !org.parentOrganizationId,
    parentName: parent?.name ?? null,
    cities,
    staff: members.map((m) => ({
      memberId: m.memberId,
      userId: m.userId,
      email: m.email,
      roles: m.role.split(",").map((r) => r.trim()).filter(Boolean),
    })),
    roleOptions,
    selfUserId: session?.user.id ?? "",
  };
}

/** Old member links carry the user publicId; the person page is keyed by membership id. */
export async function memberPageHref(userPublicId: string) {
  const orgId = (await getSession())?.session.activeOrganizationId;
  const row = orgId ? (await getMembersForOrgs([orgId])).find((m) => m.id === userPublicId) : undefined;
  return row ? `/dashboard/organization/people/${row.memberId}` : "/dashboard/organization/people";
}
