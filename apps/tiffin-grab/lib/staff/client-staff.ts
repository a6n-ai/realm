import { and, eq, inArray, ne, notExists, notInArray, or } from "drizzle-orm";
import { db } from "@/db/client";
import { invitation, member, users } from "@/db/schema";
import { getDefaultOrgId } from "@/lib/services/organizations.service";

/**
 * Staff who may be handed the default client's orders, inquiries and tickets (all are filed under it): its members, and
 * anyone no other client has added or invited. Compose with activeStaffWhere where activeness matters.
 */
export async function inDefaultClient() {
  const main = await getDefaultOrgId();
  if (!main) return undefined;
  const membersHere = db.select({ id: member.userId }).from(member).where(eq(member.organizationId, main));
  const membersElsewhere = db.select({ id: member.userId }).from(member).where(ne(member.organizationId, main));
  const invitedElsewhere = db
    .select({ id: invitation.id })
    .from(invitation)
    .where(and(eq(invitation.email, users.email), ne(invitation.organizationId, main), eq(invitation.status, "pending")));
  return or(inArray(users.id, membersHere), and(notInArray(users.id, membersElsewhere), notExists(invitedElsewhere)));
}
