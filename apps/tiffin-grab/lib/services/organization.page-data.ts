import { desc, eq, inArray } from "drizzle-orm";
import { whoCan, type WhoCanHit } from "@foundry/crm";
import { pageOffset, parseFilterState } from "@foundry/design-system/filters/parse-filter-state";
import { parseSort } from "@foundry/design-system/list-sort";
import { loadMemberPanel } from "@/app/(dashboard)/dashboard/organization/members/member-panel-data";
import type { InviteRow } from "@/app/(dashboard)/dashboard/organization/invites/invite-status";
import { matchesCondition } from "@/app/(dashboard)/dashboard/organization/members/member-filter";
import { buildPeopleSpec } from "@/app/(dashboard)/dashboard/organization/members/people-spec";
import { toPeopleRows } from "@/app/(dashboard)/dashboard/organization/members/people-rows";
import { inviteBucket, type InviteBucket } from "@/app/(dashboard)/dashboard/organization/org-stats";
import type { RoleItem } from "@/app/(dashboard)/dashboard/organization/roles/role-summary";
import { countPendingInvites, getInvitationsForOrgs } from "@/app/(dashboard)/dashboard/organization/invites/invites-query";
import { getMembersForOrgs } from "@/app/(dashboard)/dashboard/organization/members/members-query";
import type { ActivityItem } from "@/app/(dashboard)/dashboard/organization/overview/recent-activity";
import { db } from "@/db/client";
import { invitation, member, users } from "@/db/schema";
import { can, canIn } from "@/lib/auth/guards";
import { effectivePermissions, getOrgAccess } from "@/lib/auth/org-access";
import { RESOURCE_LABELS, orgRoles } from "@/lib/auth/permissions";
import { getRoleChoices, getRoleChoicesFor } from "@/lib/auth/role-options";
import { getSession } from "@/lib/auth/session";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs";
import { requestNow } from "@/lib/dates/request-now";
import { summarizeAttention } from "@/lib/services/org-health";
import { getOrgAccessMatrix } from "@/lib/services/org-access-matrix";
import { loadOrgHealthRows } from "@/lib/services/org-health-query";
import { getMemberOrganizations, getOrganization, getRoleHolderCounts, listCustomRoles, listFranchiseCities, listMembers, listOrganizations } from "@/lib/services/organizations.service";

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

const INVITE_BUCKETS: readonly InviteBucket[] = ["pending", "accepted", "expired", "canceled"];

function bucketCounts(rows: InviteRow[], now: number): Record<InviteBucket | "all", number> {
  const counts = { pending: 0, accepted: 0, expired: 0, canceled: 0, all: rows.length };
  for (const r of rows) counts[inviteBucket(r, now)]++;
  return counts;
}

// Small dataset (org-scoped staff count), so filter, search and sort run in memory before paging.
export async function peoplePageData(sp: Record<string, string | undefined>) {
  const session = await getSession();
  const activeOrgId = session?.session.activeOrganizationId;

  const sort = parseSort(sp, ["name", "role", "status"], { column: "name", dir: "asc" });
  const SORT_COLUMNS = { name: "name", role: "orgRole", status: "status" } as const;

  const visible = await resolveSessionVisibleOrgIds(session);
  const inviteOrgIds = visible === "all" ? (await listOrganizations()).map((o) => o.id) : visible;

  const [{ options, canInvite }, members, matrix, invites, directOrgs] = await Promise.all([
    getRoleChoices(),
    activeOrgId ? getMembersForOrgs([activeOrgId]) : [],
    activeOrgId ? getOrgAccessMatrix(activeOrgId) : null,
    getInvitationsForOrgs(inviteOrgIds),
    getMemberOrganizations(session),
  ]);

  const aboveViewer = options.filter((o) => o.locked).map((o) => o.value);
  const owners = matrix?.rows.filter((r) => r.roles.includes("owner")).length ?? 0;
  const people = toPeopleRows(members, matrix?.rows ?? [], RESOURCE_LABELS, session?.user.id ?? null, aboveViewer);
  const nameById = new Map((matrix?.rows ?? []).map((r) => [r.id, r.name]));

  const { condition, page } = parseFilterState(buildPeopleSpec(options, RESOURCE_LABELS), sp);

  const who = sp.who?.trim() ?? "";
  const hits: WhoCanHit[] = matrix && who ? whoCan(matrix.rows, RESOURCE_LABELS, who) : [];
  // A "who can" query keeps only the holders of a matching permission, even when none match.
  const holderIds = who ? new Set(hits.flatMap((h) => h.holders.map((x) => x.rowId))) : null;

  const filtered = people.filter(
    (r) => (!condition || matchesCondition(r, condition)) && (!holderIds || holderIds.has(r.memberId)),
  );
  const dir = sort.dir === "asc" ? 1 : -1;
  const sortField = SORT_COLUMNS[sort.column];
  filtered.sort((a, b) => String(a[sortField] ?? "").localeCompare(String(b[sortField] ?? "")) * dir);

  const total = filtered.length;
  const from = pageOffset(page.page, page.size);
  const rows = filtered.slice(from, from + page.size);

  const now = requestNow();
  const inviteStatus = INVITE_BUCKETS.find((b) => b === sp.invite);
  const shownInvites = inviteStatus ? invites.filter((r) => inviteBucket(r, now) === inviteStatus) : invites;

  return {
    figures: {
      staff: members.map((m) => ({ id: m.id, memberId: m.memberId, status: m.status, passwordSet: m.passwordSet })),
      access: (matrix?.rows ?? []).map((r) => ({ id: r.id, roles: r.roles })),
      builtIns: Object.keys(orgRoles),
    },
    canInvite,
    platformAdmins: matrix?.platformAdmins.map((a) => a.name) ?? [],
    noRoleCount: matrix?.noRole.length ?? 0,
    who,
    hits,
    names: Object.fromEntries(nameById),
    resources: RESOURCE_LABELS,
    list: { rows, total, page: page.page, size: page.size, sort, roleCtx: { options, aboveViewer, owners } },
    invites: { rows: shownInvites, status: inviteStatus ?? ("all" as const), counts: bucketCounts(invites, now), actionableOrgIds: directOrgs.map((o) => o.id) },
  };
}

/** One person's panel, or null when the viewer may not see them. */
export async function personPageData(memberId: string) {
  const data = await loadMemberPanel(memberId);
  return data ? { data, resources: RESOURCE_LABELS } : null;
}

export async function rolesPageData() {
  const session = await getSession();
  const organizationId = session?.session.activeOrganizationId;
  const [access, custom, counts, canCreate, canUpdate, canDelete, canManageMembers] = await Promise.all([
    getOrgAccess(),
    organizationId ? listCustomRoles(organizationId) : [],
    organizationId ? getRoleHolderCounts(organizationId) : ({} as Record<string, number>),
    can({ ac: ["create"] }),
    can({ ac: ["update"] }),
    can({ ac: ["delete"] }),
    can({ member: ["update"] }),
  ]);
  // Holders and candidates for the editor's member list. Needs member:update, not just ac:read.
  const members =
    organizationId && canManageMembers
      ? (await getMembersForOrgs([organizationId])).map((m) => ({ memberId: m.memberId, name: m.name, email: m.email, orgRole: m.orgRole }))
      : null;
  const roles: RoleItem[] = [
    ...Object.entries(orgRoles).map(([name, role]) => ({
      name,
      id: null,
      permission: Object.fromEntries(Object.entries(role.statements).map(([k, v]) => [k, [...(v as string[])]])),
      members: counts[name] ?? 0,
    })),
    ...custom.map((r) => ({ name: r.role, id: r.id, permission: r.permission, members: counts[r.role] ?? 0 })),
  ];
  const grantable = effectivePermissions(access);

  return { roles, resources: RESOURCE_LABELS, grantable, canCreate, canUpdate, canDelete, members };
}
