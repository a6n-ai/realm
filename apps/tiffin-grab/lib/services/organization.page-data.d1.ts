import type { Permissions } from "@foundry/auth";
import type { RoleValue } from "@foundry/commons";
import { whoCan, type AccessRow, type ChipContext, type PermissionMap, type WhoCanHit } from "@foundry/crm";
import { pageOffset, parseFilterState } from "@foundry/design-system/filters/parse-filter-state";
import { parseSort } from "@foundry/design-system/list-sort";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import type { InviteRow } from "@/app/(dashboard)/dashboard/organization/invites/invite-status";
import { isInviteExpired } from "@/app/(dashboard)/dashboard/organization/invites/invite-status";
import { matchesCondition } from "@/app/(dashboard)/dashboard/organization/members/member-filter";
import type { MemberRow } from "@/app/(dashboard)/dashboard/organization/members/members-query";
import { toPeopleRows } from "@/app/(dashboard)/dashboard/organization/members/people-rows";
import { buildPeopleSpec } from "@/app/(dashboard)/dashboard/organization/members/people-spec";
import { inviteBucket, type InviteBucket } from "@/app/(dashboard)/dashboard/organization/org-stats";
import type { ActivityItem } from "@/app/(dashboard)/dashboard/organization/overview/recent-activity";
import type { RoleItem } from "@/app/(dashboard)/dashboard/organization/roles/role-summary";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { RESOURCE_LABELS, orgRoles } from "@/lib/auth/permissions";
import type { RoleChoice, RoleOption } from "@/lib/auth/role-options.d1";
import { getOrgAccessMatrix } from "@/lib/services/org-access-matrix.d1";
import { summarizeAttention } from "@/lib/services/org-health";
import { loadOrgHealthRows } from "@/lib/services/org-health-query.d1";
import {
  getDefaultOrgId,
  getMemberOrganizations,
  getOrganization,
  getRoleHolderCounts,
  listClientCities,
  listCustomRoles,
  listMembers,
  listMembershipsForUser,
  listOrganizations,
} from "@/lib/services/organizations.service.d1";
import { noVisibleOrgs, sees, type Visible } from "@/lib/tenant/org-scope.d1";

const scopeIds = (visible: Visible, orgIds: string[]): string[] =>
  noVisibleOrgs(visible) ? [] : visible === "all" ? orgIds : orgIds.filter((id) => visible.includes(id));

export async function getMembersForOrgsD1(db: Db, visible: Visible, orgIds: string[], now: number): Promise<MemberRow[]> {
  const scoped = scopeIds(visible, orgIds);
  if (scoped.length === 0) return [];
  const rows = await db
    .select({
      id: s.users.id,
      name: s.users.name,
      email: s.users.email,
      phone: s.users.phone,
      role: s.users.role,
      status: s.users.status,
      passwordSet: s.users.passwordSet,
      invitationStatus: s.invitation.status,
      invitationExpiresAt: s.invitation.expiresAt,
      organizationId: s.member.organizationId,
      memberId: s.member.id,
      orgRole: s.member.role,
      joinedAt: s.member.createdAt,
    })
    .from(s.member)
    .innerJoin(s.users, eq(s.users.id, s.member.userId))
    .leftJoin(s.invitation, and(eq(s.invitation.email, s.users.email), eq(s.invitation.organizationId, s.member.organizationId)))
    .where(sql`${s.member.organizationId} in (select value from json_each(${JSON.stringify(scoped)}))`)
    .orderBy(s.users.id, desc(s.invitation.createdAt));

  const seen = new Set<string>();
  const out: MemberRow[] = [];
  for (const r of rows) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    let invitationStatus: MemberRow["invitationStatus"] = "none";
    if (r.invitationStatus === "pending") {
      invitationStatus = isInviteExpired(r.invitationStatus, r.invitationExpiresAt, now) ? "expired" : "pending";
    } else if (r.invitationStatus === "accepted") {
      invitationStatus = "accepted";
    }
    out.push({
      id: r.id,
      name: r.name,
      email: r.email,
      phone: r.phone,
      role: r.role as RoleValue,
      status: r.status,
      passwordSet: r.passwordSet,
      invitationStatus,
      organizationId: r.organizationId!,
      memberId: r.memberId,
      orgRole: r.orgRole,
      joinedAt: r.joinedAt,
    });
  }
  return out;
}

async function getInvitationsForOrgsD1(db: Db, visible: Visible, orgIds: string[]): Promise<InviteRow[]> {
  const scoped = scopeIds(visible, orgIds);
  if (scoped.length === 0) return [];
  const rows = await db
    .select({
      id: s.invitation.id,
      email: s.invitation.email,
      role: s.invitation.role,
      status: s.invitation.status,
      expiresAt: s.invitation.expiresAt,
      organizationId: s.invitation.organizationId,
      userId: s.users.id,
    })
    .from(s.invitation)
    .leftJoin(s.users, eq(s.users.email, s.invitation.email))
    .where(sql`${s.invitation.organizationId} in (select value from json_each(${JSON.stringify(scoped)}))`)
    .orderBy(desc(s.invitation.createdAt));

  return rows.map((r) => ({
    id: r.id,
    userId: r.userId ?? "",
    email: r.email,
    role: r.role ?? "member",
    status: r.status,
    expiresAt: r.expiresAt.toISOString(),
    organizationId: r.organizationId!,
  }));
}

async function countPendingInvitesD1(db: Db, visible: Visible, orgIds: string[], now: number): Promise<number> {
  const scoped = scopeIds(visible, orgIds);
  if (scoped.length === 0) return 0;
  const [row] = await db
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(s.invitation)
    .where(
      and(
        sql`${s.invitation.organizationId} in (select value from json_each(${JSON.stringify(scoped)}))`,
        eq(s.invitation.status, "pending"),
        gt(s.invitation.expiresAt, new Date(now)),
      ),
    );
  return Number(row?.n ?? 0);
}

export function organizationFrame(canReadRoles: boolean) {
  return { canReadRoles };
}

export async function organizationOverviewData(
  db: Db,
  visible: Visible,
  canManageOrg: (orgId: string) => Promise<boolean>,
  now = Date.now(),
) {
  if (noVisibleOrgs(visible)) {
    return {
      clients: [],
      staff: [],
      pendingInvites: 0,
      attention: summarizeAttention({ now, invites: [], members: [], customRoles: [], builtIns: Object.keys(orgRoles), clients: [], manageable: new Set() }),
      activity: [] as ActivityItem[],
    };
  }
  const allOrgs = await listOrganizations(db, visible);
  const orgIds = allOrgs.map((o) => o.id);
  const defaultId = await getDefaultOrgId(db);
  const others = allOrgs.filter((o) => o.id !== defaultId).map((o) => ({ id: o.id, name: o.name }));
  const orgsJson = JSON.stringify(orgIds);

  const [members, pendingInviteCount, recentInvites, recentMembers, health, allInvites, manageableFlags] = await Promise.all([
    getMembersForOrgsD1(db, visible, orgIds, now),
    countPendingInvitesD1(db, visible, orgIds, now),
    orgIds.length === 0
      ? []
      : db
          .select({ email: s.invitation.email, createdAt: s.invitation.createdAt })
          .from(s.invitation)
          .where(sql`${s.invitation.organizationId} in (select value from json_each(${orgsJson}))`)
          .orderBy(desc(s.invitation.createdAt))
          .limit(10),
    orgIds.length === 0
      ? []
      : db
          .select({ name: s.users.name, email: s.users.email, createdAt: s.member.createdAt })
          .from(s.member)
          .innerJoin(s.users, eq(s.users.id, s.member.userId))
          .where(sql`${s.member.organizationId} in (select value from json_each(${orgsJson}))`)
          .orderBy(desc(s.member.createdAt))
          .limit(10),
    loadOrgHealthRows(db, visible, orgIds),
    getInvitationsForOrgsD1(db, visible, orgIds),
    Promise.all(others.map((o) => canManageOrg(o.id))),
  ]);

  const attention = summarizeAttention({
    now,
    invites: allInvites,
    members: health.members.map((m) => ({ ...m, organizationId: m.organizationId! })),
    customRoles: health.customRoles.map((m) => ({ ...m, organizationId: m.organizationId! })),
    builtIns: Object.keys(orgRoles),
    clients: others,
    manageable: new Set(others.filter((_, i) => manageableFlags[i]).map((o) => o.id)),
  });

  const activity: ActivityItem[] = [
    ...recentInvites.map((r) => ({ kind: "invited" as const, email: r.email, at: r.createdAt.toISOString() })),
    ...recentMembers.map((r) => ({ kind: "joined" as const, name: r.name, email: r.email, at: r.createdAt.toISOString() })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, 10);

  return {
    clients: allOrgs.map((o) => ({ memberCount: Number(o.memberCount) })),
    staff: members.map((m) => ({ id: m.id, role: m.role })),
    pendingInvites: pendingInviteCount,
    attention,
    activity,
  };
}

export type ClientListRow = { id: string; name: string; clientCode: string; memberCount: number; isDefault: boolean };

export async function clientsPageData(
  db: Db,
  visible: Visible,
  search: { sort?: string; dir?: string },
  canManageOrg: (orgId: string) => Promise<boolean>,
) {
  const sort = parseSort(search, ["name", "clientCode", "memberCount"], { column: "name", dir: "asc" });
  if (noVisibleOrgs(visible)) return { rows: [] as ClientListRow[], sort };

  const [all, defaultId] = await Promise.all([listOrganizations(db, visible), getDefaultOrgId(db)]);
  const allowed = await Promise.all(all.map((o) => canManageOrg(o.id)));
  const rows: ClientListRow[] = all
    .filter((_, i) => allowed[i])
    .map((o) => ({
      id: o.id,
      name: o.name,
      clientCode: o.clientCode,
      memberCount: Number(o.memberCount),
      isDefault: o.id === defaultId,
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

/** One client and its staff, or null when outside `visible` or unmanageable. */
export async function clientPageData(
  db: Db,
  visible: Visible,
  id: string,
  opts: { selfUserId: string; roleOptions: RoleChoice[]; canManage: boolean },
) {
  if (!opts.canManage || !sees(visible, id)) return null;
  const org = await getOrganization(db, id, visible);
  if (!org) return null;
  const [members, cities, defaultId] = await Promise.all([
    listMembers(db, visible, id),
    listClientCities(db),
    getDefaultOrgId(db),
  ]);
  const { name, clientCode, region, city, address, latitude, longitude } = org;
  return {
    id,
    organization: { name, clientCode, region, city, address, latitude, longitude },
    isDefault: id === defaultId,
    cities,
    staff: members.map((m) => ({
      memberId: m.memberId,
      userId: m.userId,
      email: m.email,
      roles: m.role.split(",").map((r) => r.trim()).filter(Boolean),
    })),
    roleOptions: opts.roleOptions,
    selfUserId: opts.selfUserId,
  };
}

export async function memberPageHref(
  db: Db,
  visible: Visible,
  activeOrgId: string | null | undefined,
  userId: string,
): Promise<string> {
  if (!activeOrgId || !sees(visible, activeOrgId)) return "/dashboard/organization/people";
  const [row] = await db
    .select({ memberId: s.member.id })
    .from(s.member)
    .where(and(eq(s.member.organizationId, activeOrgId), eq(s.member.userId, userId)))
    .limit(1);
  return row ? `/dashboard/organization/people/${row.memberId}` : "/dashboard/organization/people";
}

const INVITE_BUCKETS: readonly InviteBucket[] = ["pending", "accepted", "expired", "canceled"];

function bucketCounts(rows: InviteRow[], now: number): Record<InviteBucket | "all", number> {
  const counts = { pending: 0, accepted: 0, expired: 0, canceled: 0, all: rows.length };
  for (const r of rows) counts[inviteBucket(r, now)]++;
  return counts;
}

export async function peoplePageData(
  db: Db,
  actor: { userId: string; visible: Visible; activeOrgId: string | null },
  sp: Record<string, string | undefined>,
  ctx: { options: RoleChoice[]; canInvite: boolean; now?: number },
) {
  const now = ctx.now ?? Date.now();
  const sort = parseSort(sp, ["name", "role", "status"], { column: "name", dir: "asc" });
  const SORT_COLUMNS = { name: "name", role: "orgRole", status: "status" } as const;

  const activeOrgId = actor.activeOrgId && sees(actor.visible, actor.activeOrgId) ? actor.activeOrgId : null;
  const inviteOrgIds = noVisibleOrgs(actor.visible)
    ? []
    : (await listOrganizations(db, actor.visible)).map((o) => o.id);

  const [members, matrix, invites, directOrgs] = await Promise.all([
    activeOrgId ? getMembersForOrgsD1(db, actor.visible, [activeOrgId], now) : [],
    activeOrgId ? getOrgAccessMatrix(db, actor.visible, activeOrgId) : null,
    getInvitationsForOrgsD1(db, actor.visible, inviteOrgIds),
    getMemberOrganizations(db, actor.userId),
  ]);

  const aboveViewer = ctx.options.filter((o) => o.locked).map((o) => o.value);
  const owners = matrix?.rows.filter((r) => r.roles.includes("owner")).length ?? 0;
  const people = toPeopleRows(members, matrix?.rows ?? [], RESOURCE_LABELS, actor.userId, aboveViewer);
  const nameById = new Map((matrix?.rows ?? []).map((r) => [r.id, r.name]));

  const { condition, page } = parseFilterState(buildPeopleSpec(ctx.options, RESOURCE_LABELS), sp);

  const who = sp.who?.trim() ?? "";
  const hits: WhoCanHit[] = matrix && who ? whoCan(matrix.rows, RESOURCE_LABELS, who) : [];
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

  const inviteStatus = INVITE_BUCKETS.find((b) => b === sp.invite);
  const shownInvites = inviteStatus ? invites.filter((r) => inviteBucket(r, now) === inviteStatus) : invites;

  return {
    figures: {
      staff: members.map((m) => ({ id: m.id, memberId: m.memberId, status: m.status, passwordSet: m.passwordSet })),
      access: (matrix?.rows ?? []).map((r) => ({ id: r.id, roles: r.roles })),
      builtIns: Object.keys(orgRoles),
    },
    canInvite: ctx.canInvite,
    platformAdmins: matrix?.platformAdmins.map((a) => a.name) ?? [],
    noRoleCount: matrix?.noRole.length ?? 0,
    who,
    hits,
    names: Object.fromEntries(nameById),
    resources: RESOURCE_LABELS,
    list: { rows, total, page: page.page, size: page.size, sort, roleCtx: { options: ctx.options, aboveViewer, owners } },
    invites: {
      rows: shownInvites,
      status: inviteStatus ?? ("all" as const),
      counts: bucketCounts(invites, now),
      actionableOrgIds: directOrgs.map((o) => o.id).filter((id) => sees(actor.visible, id)),
    },
  };
}

export type MemberPanelData = {
  member: MemberRow;
  activeOrgId: string;
  access: AccessRow;
  chips: ChipContext;
  options: RoleChoice[];
  grantable: PermissionMap;
  canCreateRole: boolean;
  memberships: { organizationId: string; name: string; role: string | null }[];
  addableOrgs: { id: string; name: string; roles: RoleOption[] }[];
};

export async function personPageData(
  db: Db,
  actor: { userId: string; visible: Visible; activeOrgId: string | null },
  memberId: string,
  ctx: {
    canUpdateMember: boolean;
    canCreateRole: boolean;
    options: RoleChoice[];
    grantable: PermissionMap;
    canManageOrg: (orgId: string) => Promise<boolean>;
    roleChoicesFor: (orgId: string) => Promise<RoleChoice[]>;
    now?: number;
  },
) {
  if (!ctx.canUpdateMember || !actor.activeOrgId || !sees(actor.visible, actor.activeOrgId)) return null;
  const orgId = actor.activeOrgId;
  const now = ctx.now ?? Date.now();
  const member = (await getMembersForOrgsD1(db, actor.visible, [orgId], now)).find((m) => m.memberId === memberId);
  if (!member) return null;

  const [matrix, memberships, orgs] = await Promise.all([
    getOrgAccessMatrix(db, actor.visible, orgId),
    listMembershipsForUser(db, actor.visible, member.id),
    listOrganizations(db, actor.visible),
  ]);
  const access = matrix.rows.find((r) => r.id === memberId);
  if (!access) return null;

  const aboveViewer = ctx.options.filter((o) => o.locked).map((o) => o.value);
  const owners = matrix.rows.filter((r) => r.roles.includes("owner")).length;
  const notIn = new Set(memberships.map((m) => m.organizationId));
  const manageableFlags = await Promise.all(orgs.map((o) => ctx.canManageOrg(o.id)));
  const manageable = new Set(orgs.filter((_, i) => manageableFlags[i]).map((o) => o.id));
  const addable = orgs.filter((o) => !notIn.has(o.id) && manageable.has(o.id));
  const addableOrgs = await Promise.all(
    addable.map(async (o) => ({
      id: o.id,
      name: o.name,
      roles: (await ctx.roleChoicesFor(o.id)).filter((r) => !r.locked),
    })),
  );

  const data: MemberPanelData = {
    member,
    activeOrgId: orgId,
    access,
    chips: {
      self: actor.userId === member.id,
      roleCount: access.roles.length,
      targetAboveViewer: access.roles.some((r) => aboveViewer.includes(r)),
      lastOwnerRole: owners <= 1 ? "owner" : undefined,
      aboveViewer,
    },
    options: ctx.options,
    grantable: ctx.grantable,
    canCreateRole: ctx.canCreateRole,
    memberships: memberships
      .filter((m) => m.organizationId === orgId || manageable.has(m.organizationId))
      .map((m) => ({
        organizationId: m.organizationId,
        name: m.organizationName,
        role: m.organizationId === orgId ? m.role : null,
      })),
    addableOrgs: addableOrgs.filter((o) => o.roles.length > 0),
  };
  return { data, resources: RESOURCE_LABELS };
}

export async function rolesPageData(
  db: Db,
  visible: Visible,
  organizationId: string | null | undefined,
  ctx: {
    grantable: Permissions;
    canCreate: boolean;
    canUpdate: boolean;
    canDelete: boolean;
    canManageMembers: boolean;
    now?: number;
  },
) {
  const orgId = organizationId && sees(visible, organizationId) ? organizationId : null;
  const now = ctx.now ?? Date.now();
  const [custom, counts, members] = await Promise.all([
    orgId ? listCustomRoles(db, visible, orgId) : [],
    orgId ? getRoleHolderCounts(db, visible, orgId) : ({} as Record<string, number>),
    orgId && ctx.canManageMembers
      ? (await getMembersForOrgsD1(db, visible, [orgId], now)).map((m) => ({ memberId: m.memberId, name: m.name, email: m.email, orgRole: m.orgRole }))
      : null,
  ]);
  const roles: RoleItem[] = [
    ...Object.entries(orgRoles).map(([name, role]) => ({
      name,
      id: null,
      permission: Object.fromEntries(Object.entries(role.statements).map(([k, v]) => [k, [...(v as string[])]])),
      members: counts[name] ?? 0,
    })),
    ...custom.map((r) => ({ name: r.role, id: r.id, permission: r.permission, members: counts[r.role] ?? 0 })),
  ];
  return { roles, resources: RESOURCE_LABELS, grantable: ctx.grantable, canCreate: ctx.canCreate, canUpdate: ctx.canUpdate, canDelete: ctx.canDelete, members };
}
