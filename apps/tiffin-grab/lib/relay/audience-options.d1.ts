import { asc, desc, eq, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

export type AudienceOptions = {
  lists: { id: string; name: string; size: number; createdAt: number }[];
  groups: { id: string; name: string; size: number }[];
};

/**
 * What the campaign's audience step offers.
 * D1 has no local `contact_list` table (Relay owns contact lists), so `lists` is empty;
 * customer groups come from `coin_grant_groups` / `coin_grant_group_members`.
 */
export async function audienceOptions(db: Db): Promise<AudienceOptions> {
  const groups = await db
    .select({
      id: s.customerGroups.id,
      name: s.customerGroups.name,
      size: sql<number>`cast(count(${s.customerGroupMembers.userId}) as integer)`,
    })
    .from(s.customerGroups)
    .leftJoin(s.customerGroupMembers, eq(s.customerGroupMembers.groupId, s.customerGroups.id))
    .groupBy(s.customerGroups.id)
    .orderBy(desc(sql`${s.customerGroups}.rowid`), asc(s.customerGroups.id));
  return {
    lists: [],
    groups: groups.map((g) => ({ ...g, size: Number(g.size) })),
  };
}
