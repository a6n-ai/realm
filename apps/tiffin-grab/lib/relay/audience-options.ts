import { count, desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { contactList, customerGroupMembers, customerGroups } from "@/db/schema";
import { notGroupBacked } from "@/lib/notifications/lists";

export type AudienceOptions = {
  lists: { id: string; name: string; size: number; createdAt: number }[];
  groups: { id: string; name: string; size: number }[];
};

/** What the campaign's audience step offers. A list built from a group is left out: the group itself is offered. */
export async function audienceOptions(): Promise<AudienceOptions> {
  const [lists, groups] = await Promise.all([
    db
      .select({ id: contactList.publicId, name: contactList.name, size: contactList.memberCount, createdAt: contactList.createdAt })
      .from(contactList)
      .where(notGroupBacked())
      .orderBy(desc(contactList.createdAt)),
    db
      .select({ id: customerGroups.publicId, name: customerGroups.name, size: count(customerGroupMembers.userId) })
      .from(customerGroups)
      .leftJoin(customerGroupMembers, eq(customerGroupMembers.groupId, customerGroups.id))
      .groupBy(customerGroups.id)
      .orderBy(desc(customerGroups.id)),
  ]);
  return { lists: lists.map((l) => ({ ...l, size: Number(l.size), createdAt: Number(l.createdAt) })), groups };
}
