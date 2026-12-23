// D1 sibling of organizations.service.ts. Reads and writes that name an organization take the caller's `visible` set and fail closed:
// an organization outside it reads as not found. The few public readers (locations, brand address) are marked.
import type { OrgLocation } from "@foundry/commons";
import { NotFoundError } from "@foundry/commons";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { customerVisible } from "@/lib/tenant/customer-scope.d1";
import { noVisibleOrgs, orgScope, sees, type Visible } from "@/lib/tenant/org-scope.d1";

export type MemberOrganization = { id: string; name: string; clientCode: string };

/** Every org the signed-in user (`self`, from the session) has a member row in, for the header switcher. */
export async function getMemberOrganizations(db: Db, self: string | null): Promise<MemberOrganization[]> {
  if (!self) return [];
  return db.select({ id: s.organization.id, name: s.organization.name, clientCode: s.organization.clientCode })
    .from(s.member).innerJoin(s.organization, eq(s.organization.id, s.member.organizationId)).where(eq(s.member.userId, self));
}

export const BRAND_CLIENT_CODE = "TG";

/** The default client: flagged, else the brand client code, else the oldest. A system read: it names no one's data. */
export async function getDefaultOrgId(db: Pick<Db, "select">): Promise<string | null> {
  const [row] = await db.select({ id: s.organization.id }).from(s.organization)
    .orderBy(desc(s.organization.isDefaultLocation), sql`${s.organization.clientCode} is not ${BRAND_CLIENT_CODE}`, asc(s.organization.createdAt), sql`rowid`).limit(1);
  return row?.id ?? null;
}

/** Public: the default client's address, for receipts and the footer. */
export async function getBrandOrganizationAddress(db: Db): Promise<string | null> {
  const id = await getDefaultOrgId(db);
  if (!id) return null;
  const [row] = await db.select({ address: s.organization.address }).from(s.organization).where(eq(s.organization.id, id)).limit(1);
  return row?.address ?? null;
}

export type OrganizationListRow = { id: string; name: string; clientCode: string; memberCount: number };

export async function listOrganizations(db: Db, visible: Visible): Promise<OrganizationListRow[]> {
  if (noVisibleOrgs(visible)) return [];
  return db.select({ id: s.organization.id, name: s.organization.name, clientCode: s.organization.clientCode, memberCount: sql<number>`count(${s.member.id})` })
    .from(s.organization).leftJoin(s.member, eq(s.member.organizationId, s.organization.id)).where(orgScope(s.organization.id, visible)).groupBy(s.organization.id);
}

export type ClientLocation = OrgLocation & { id: string; name: string; clientCode: string };

/** Public-safe location listing (no member counts, only clients with a city set). */
export async function listClientLocations(db: Db): Promise<ClientLocation[]> {
  return db.select({
    id: s.organization.id, name: s.organization.name, clientCode: s.organization.clientCode, city: s.organization.city,
    address: s.organization.address, latitude: s.organization.latitude, longitude: s.organization.longitude,
  }).from(s.organization).where(sql`${s.organization.city} is not null`);
}

export async function listClientCities(db: Db): Promise<string[]> {
  const rows = await db.selectDistinct({ city: s.organization.city }).from(s.organization).where(sql`${s.organization.city} is not null`);
  return rows.map((r) => r.city!).sort();
}

export async function getOrganization(db: Db, id: string, visible: Visible) {
  if (!sees(visible, id)) return null;
  const [row] = await db.select().from(s.organization).where(eq(s.organization.id, id)).limit(1);
  return row ?? null;
}

export type UpdateOrganizationInput = { name: string; clientCode: string; region: string | null } & OrgLocation;
export type UpdateOrganizationResult = { ok: true } | { ok: false; error: string };

const isCode = (e: unknown) => [e, (e as { cause?: unknown })?.cause].some((x) => /UNIQUE constraint failed: organization\.client_code/i.test(String((x as Error)?.message ?? x ?? "")));

/** `invalidate` (filter-option cache) runs after the write. An organization outside `visible` reads as not found. */
export async function updateOrganization(db: Db, visible: Visible, id: string, fields: UpdateOrganizationInput, invalidate?: () => Promise<void>): Promise<UpdateOrganizationResult> {
  if (!sees(visible, id)) return { ok: false, error: "Organization not found." };
  try {
    await db.update(s.organization).set({ name: fields.name, clientCode: fields.clientCode, region: fields.region, city: fields.city, address: fields.address, latitude: fields.latitude, longitude: fields.longitude }).where(eq(s.organization.id, id));
    await invalidate?.();
    return { ok: true };
  } catch (e) {
    if (isCode(e)) return { ok: false, error: "That client code is already in use." };
    return { ok: false, error: e instanceof Error ? e.message : "Update failed." };
  }
}

export type MemberRow = { memberId: string; userId: string; email: string; role: string };

export async function listMembers(db: Db, visible: Visible, organizationId: string): Promise<MemberRow[]> {
  if (!sees(visible, organizationId)) return [];
  const rows = await db.select({ memberId: s.member.id, userId: s.users.id, email: s.users.email, role: s.member.role })
    .from(s.member).innerJoin(s.users, eq(s.users.id, s.member.userId)).where(eq(s.member.organizationId, organizationId));
  return rows.map((r) => ({ memberId: r.memberId, userId: r.userId, email: r.email ?? "", role: r.role }));
}

export type MemberRole = string;

/** The people an add-member action may reach: customers or members of the actor's clients, and people with no client tie at all. */
const addableUser = (visible: Visible) => {
  const untied = sql`(not exists (select 1 from orders uo where uo.user_id = ${s.users.id}) and not exists (select 1 from member um where um.user_id = ${s.users.id}))`;
  return sql`(${customerVisible(sql`${s.users.id}`, visible)} or ${untied})`;
};

/**
 * Idempotent: the unique (org, user) index makes a repeat or a concurrent add a no-op. The org must be visible, and so must the person: one
 * tied to another client reads as "User not found", exactly as `searchUsersByEmail` never lists them.
 */
export async function addMember(db: Db, visible: Visible, organizationId: string, userId: string, role: MemberRole): Promise<void> {
  if (!sees(visible, organizationId)) throw new NotFoundError("Organization not found");
  const [u] = await db.select({ id: s.users.id }).from(s.users).where(and(eq(s.users.id, userId), addableUser(visible))).limit(1);
  if (!u) throw new Error("User not found");
  await db.insert(s.member).values({ organizationId, userId, role } as never).onConflictDoNothing();
}

export async function removeMember(db: Db, visible: Visible, organizationId: string, userId: string): Promise<void> {
  if (!sees(visible, organizationId)) throw new NotFoundError("Organization not found");
  await db.delete(s.member).where(and(eq(s.member.organizationId, organizationId), eq(s.member.userId, userId)));
}

export type UserSearchRow = { publicId: string; email: string };

/**
 * Add-member search. A user tied to an organization the actor cannot see (an order or a membership there) is never matched or returned:
 * only users the actor can see, and users with no organization tie at all. The email is matched literally (LIKE wildcards escaped).
 */
export async function searchUsersByEmail(db: Db, visible: Visible, query: string): Promise<UserSearchRow[]> {
  const trimmed = query.trim();
  if (!trimmed || noVisibleOrgs(visible)) return [];
  const needle = `%${trimmed.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = await db.select({ publicId: s.users.id, email: s.users.email }).from(s.users)
    .where(and(sql`lower(${s.users.email}) like ${needle} escape '\\'`, addableUser(visible))).limit(8);
  return rows.filter((r): r is UserSearchRow => r.email !== null);
}

export type CustomRoleRow = { id: string; role: string; permission: Record<string, string[]> };

export async function listCustomRoles(db: Db, visible: Visible, organizationId: string): Promise<CustomRoleRow[]> {
  if (!sees(visible, organizationId)) return [];
  const rows = await db.select({ id: s.organizationRole.id, role: s.organizationRole.role, permission: s.organizationRole.permission })
    .from(s.organizationRole).where(eq(s.organizationRole.organizationId, organizationId)).orderBy(asc(s.organizationRole.role));
  return rows.map((r) => ({ ...r, permission: JSON.parse(r.permission) as Record<string, string[]> }));
}

export async function listCustomRoleNames(db: Db, visible: Visible, organizationId: string): Promise<string[]> {
  return (await listCustomRoles(db, visible, organizationId)).map((r) => r.role);
}

export async function getMemberInOrg(db: Db, visible: Visible, organizationId: string, memberId: string) {
  if (!sees(visible, organizationId)) return null;
  const [row] = await db.select({ id: s.member.id, userId: s.member.userId, role: s.member.role }).from(s.member)
    .where(and(eq(s.member.organizationId, organizationId), eq(s.member.id, memberId))).limit(1);
  return row ?? null;
}

/** How many members hold each role (comma lists count once per role). */
export async function getRoleHolderCounts(db: Db, visible: Visible, organizationId: string): Promise<Record<string, number>> {
  if (!sees(visible, organizationId)) return {};
  const rows = await db.select({ role: s.member.role }).from(s.member).where(eq(s.member.organizationId, organizationId));
  const counts: Record<string, number> = {};
  for (const r of rows) for (const name of new Set(r.role.split(",").map((x) => x.trim()).filter(Boolean))) counts[name] = (counts[name] ?? 0) + 1;
  return counts;
}

export async function countOwners(db: Db, visible: Visible, organizationId: string): Promise<number> {
  return (await getRoleHolderCounts(db, visible, organizationId)).owner ?? 0;
}

export type UserMembershipRow = { memberId: string; organizationId: string; organizationName: string; role: string };

/** A user's memberships, limited to the organizations the caller can see. */
export async function listMembershipsForUser(db: Db, visible: Visible, userId: string): Promise<UserMembershipRow[]> {
  if (noVisibleOrgs(visible)) return [];
  return db.select({ memberId: s.member.id, organizationId: s.organization.id, organizationName: s.organization.name, role: s.member.role })
    .from(s.member).innerJoin(s.organization, eq(s.organization.id, s.member.organizationId))
    .where(and(eq(s.member.userId, userId), orgScope(s.organization.id, visible)));
}

