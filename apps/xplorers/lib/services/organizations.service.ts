import { eq } from "drizzle-orm";
import { db } from "@/db/d1/client";
import { inList } from "@/db/d1/atomic";
import { member, organization, users } from "@/db/d1/schema";

async function resolveUserId(publicId: string): Promise<string | null> {
  const [row] = await db.select({ id: users.id }).from(users).where(eq(users.publicId, publicId)).limit(1);
  return row?.id ?? null;
}

export type MemberOrganization = { id: string; name: string; clientCode: string };

export async function getMemberOrganizations(session: { user: { id: string } } | null): Promise<MemberOrganization[]> {
  if (!session) return [];
  const userId = await resolveUserId(session.user.id);
  if (!userId) return [];
  const directRows = await db
    .select({
      id: organization.id,
      name: organization.name,
      clientCode: organization.clientCode,
      parentOrganizationId: organization.parentOrganizationId,
    })
    .from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .where(eq(member.userId, userId));

  const brandIds = directRows.filter((r) => r.parentOrganizationId === null).map((r) => r.id);
  const franchiseRows = brandIds.length
    ? await db
        .select({ id: organization.id, name: organization.name, clientCode: organization.clientCode })
        .from(organization)
        .where(inList(organization.parentOrganizationId, brandIds))
    : [];

  const byId = new Map<string, MemberOrganization>();
  for (const r of [...directRows, ...franchiseRows]) byId.set(r.id, { id: r.id, name: r.name, clientCode: r.clientCode });
  return [...byId.values()];
}

export async function addMember(organizationId: string, userPublicId: string, role: string): Promise<void> {
  const userId = await resolveUserId(userPublicId);
  if (!userId) throw new Error("User not found");
  await db.insert(member).values({ organizationId, userId, role }).onConflictDoNothing({ target: [member.organizationId, member.userId] });
}
