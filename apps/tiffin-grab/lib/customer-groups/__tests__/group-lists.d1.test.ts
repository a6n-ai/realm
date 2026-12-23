import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { emailGroup, staleGroupsForCampaign, syncAllGroupContactLists, syncGroupContactList, syncGroupsForUser } from "../group-lists.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let n = 0;
const user = async (over: Record<string, unknown> = {}) => {
  n += 1;
  return (await h.db.insert(s.users).values({ name: `P ${n}`, email: `grp${n}@example.com`, phone: `+14035552${String(100 + n).padStart(3, "0")}`, notifyEmail: true, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date(), ...over } as never).returning())[0]!;
};
const group = async (members: { id: string }[]) => {
  const [g] = await h.db.insert(s.customerGroups).values({ name: `G${n}`, filters: {} } as never).returning();
  await h.db.insert(s.customerGroupMembers).values(members.map((m) => ({ groupId: g!.id, userId: m.id })) as never);
  return g!;
};
const emails = async (listId: string) => (await h.db.select({ e: s.contactListMember.email }).from(s.contactListMember).where(eq(s.contactListMember.listId, listId))).map((r) => r.e).sort();

describe("customer group contact lists on D1", () => {
  it("builds the list from emailable members and replaces it wholesale on resync", async () => {
    const a = await user();
    const b = await user();
    const optedOut = await user({ notifyEmail: false });
    const g = await group([a, b, optedOut]);
    const { contactListPublicId: listId } = await syncGroupContactList(h.db, g.id);
    expect(await emails(listId)).toEqual([a.email, b.email].sort());
    expect((await h.db.select().from(s.contactList).where(eq(s.contactList.id, listId)))[0]!.memberCount).toBe(2);

    await h.db.update(s.users).set({ notifyEmail: false } as never).where(eq(s.users.id, b.id));
    await syncGroupsForUser(h.db, b.id);
    expect(await emails(listId)).toEqual([a.email]);
    expect((await syncGroupContactList(h.db, g.id)).contactListPublicId).toBe(listId);
  });

  it("two racing first syncs leave exactly one list on the group", async () => {
    const a = await user();
    const g = await group([a]);
    await Promise.all([syncGroupContactList(h.db, g.id), syncGroupContactList(h.db, g.id)]);
    const [row] = await h.db.select().from(s.customerGroups).where(eq(s.customerGroups.id, g.id));
    const lists = await h.db.select().from(s.contactList).where(eq(s.contactList.name, `Customer group · ${g.name}`));
    expect(lists).toHaveLength(1);
    expect(row!.contactListPublicId).toBe(lists[0]!.id);
    expect(await syncAllGroupContactLists(h.db)).toEqual([]);
  });

  it("refreshes the groups behind a campaign audience and emails a group", async () => {
    const a = await user();
    const g = await group([a]);
    const { campaignPublicId } = await emailGroup(h.db, g.id, null);
    expect(await staleGroupsForCampaign(h.db, campaignPublicId)).toEqual([]);
    const [camp] = await h.db.select().from(s.campaign).where(eq(s.campaign.id, campaignPublicId));
    expect((camp!.audience as { listIds: string[] }).listIds).toHaveLength(1);
    const actions = await h.db.select().from(s.customerGroupActions).where(eq(s.customerGroupActions.groupId, g.id));
    expect(actions.map((x) => x.kind)).toEqual(["email"]);
  });
});
