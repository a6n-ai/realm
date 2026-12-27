import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { fakeRelay } from "@/lib/relay/__tests__/fake-relay";
import { parseAudienceValue } from "@/lib/relay/audience-value";
import { giveGroupCoins } from "../customer-groups.service.d1";
import { emailAwardedMembers, emailGroup, staleGroupsForCampaign, syncAllGroupContactLists, syncAwardedList, syncGroupContactList, syncGroupsForUser } from "../group-lists.d1";

let h: Awaited<ReturnType<typeof openD1>>;
let relay: ReturnType<typeof fakeRelay>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });
beforeEach(() => { relay = fakeRelay(); });

let n = 0;
/** A customer who paid, so they may be emailed; `paid: false` leaves the order unpaid. */
const customer = async ({ paid = true, notifyEmail = true } = {}) => {
  const { user, order } = await seedOrder(h.db, "active");
  await h.db.update(s.users).set({ notifyEmail } as never).where(eq(s.users.id, user.id));
  if (paid) await h.db.insert(s.payments).values({ orderId: order.id, amount: "10.00", status: "paid", method: "stripe", organizationId: order.organizationId } as never);
  return { id: user.id, email: user.email!.toLowerCase(), orderAt: Number(order.createdAt), order };
};
const group = async (members: { id: string }[], name = `G${(n += 1)}`) => {
  const [g] = await h.db.insert(s.customerGroups).values({ name, filters: {} } as never).returning();
  if (members.length) await h.db.insert(s.customerGroupMembers).values(members.map((m) => ({ groupId: g!.id, userId: m.id })) as never);
  return g!;
};

describe("customer group lists in Relay", () => {
  it("holds the members who may be emailed, dated by their paid order, and follows an opt-out", async () => {
    const [a, b, off, unpaid] = [await customer(), await customer(), await customer({ notifyEmail: false }), await customer({ paid: false })];
    const g = await group([a, b, off, unpaid]);
    const { listId, members } = await syncGroupContactList(h.db, relay.client, g.id);
    expect(members).toBe(2);
    expect(relay.emails(listId)).toEqual([a.email, b.email].sort());
    expect(relay.lists.get(listId)).toMatchObject({ name: `${g.name} (customer group)`, consentSource: "purchase" });
    expect(relay.lists.get(listId)!.rows.find((m) => m.email === a.email)!.consentAt).toBe(a.orderAt);

    await h.db.update(s.users).set({ notifyEmail: false } as never).where(eq(s.users.id, b.id));
    await syncGroupsForUser(h.db, () => relay.client, b.id);
    expect(relay.emails(listId)).toEqual([a.email]);
    expect((await syncGroupContactList(h.db, relay.client, g.id)).listId).toBe(listId);
  });

  it("takes over the list copied from the old tables, but never one another group holds", async () => {
    const a = await customer();
    const copied = await relay.client.createSegment({ name: "VIP (customer group)", consentSource: "purchase" });
    const [first, second] = [await group([a], "VIP"), await group([a], "VIP")];
    expect((await syncGroupContactList(h.db, relay.client, first.id)).listId).toBe(copied.id);
    expect((await syncGroupContactList(h.db, relay.client, second.id)).listId).not.toBe(copied.id);
  });

  it("ends with one list when two first syncs race, and makes a new one after a delete in Relay", async () => {
    const g = await group([await customer()]);
    const [x, y] = await Promise.all([syncGroupContactList(h.db, relay.client, g.id), syncGroupContactList(h.db, relay.client, g.id)]);
    expect(x.listId).toBe(y.listId);
    expect(relay.lists.size).toBe(1);
    relay.lists.clear();
    const again = await syncGroupContactList(h.db, relay.client, g.id);
    expect(relay.emails(again.listId)).toHaveLength(1);
  });

  it("goes on to the next group when one fails", async () => {
    await group([]);
    await group([]);
    const groups = await h.db.select({ id: s.customerGroups.id }).from(s.customerGroups);
    let calls = 0;
    const flaky = { ...relay.client, replaceMembers: (...a: Parameters<typeof relay.client.replaceMembers>) => ((calls += 1) === 1 ? Promise.reject(new Error("down")) : relay.client.replaceMembers(...a)) };
    expect(await syncAllGroupContactLists(h.db, flaky)).toEqual({ groups: groups.length, failed: 1 });
  });
});

describe("emailing a group", () => {
  it("drafts a Relay campaign that asks us for the group when it sends", async () => {
    const g = await group([await customer()]);
    const { campaignId } = await emailGroup(h.db, relay.client, g.id, null);
    const draft = relay.campaigns.get(campaignId)!;
    expect(draft.audienceKind).toBe("hook");
    expect(parseAudienceValue(draft.audienceQuery!)).toMatchObject({ groups: [g.id], lists: [], active: false });
    const actions = await h.db.select().from(s.customerGroupActions).where(eq(s.customerGroupActions.groupId, g.id));
    expect(actions.map((x) => [x.kind, x.result])).toEqual([["email", { campaignPublicId: campaignId }]]);
  });

  it("makes no draft when nobody can be emailed", async () => {
    const g = await group([await customer({ notifyEmail: false })]);
    await expect(emailGroup(h.db, relay.client, g.id, null)).rejects.toThrow(/No members to email/);
    expect(relay.campaigns.size).toBe(0);
  });

  it("blocks an old campaign that holds our own copy of a group", async () => {
    const g = await group([]);
    await h.db.update(s.customerGroups).set({ contactListPublicId: "ctl_old" } as never).where(eq(s.customerGroups.id, g.id));
    const [c] = await h.db.insert(s.campaign).values({ name: "Old", channels: ["email"], audience: { listIds: ["ctl_old"] } } as never).returning();
    expect(await staleGroupsForCampaign(h.db, c!.id)).toEqual([g.name]);
  });
});

describe("people given coins", () => {
  it("get their own list and a filled-in draft, and leave the list when they opt out", async () => {
    const [a, b] = [await customer(), await customer()];
    const g = await group([a, b]);
    const { actionPublicId } = await giveGroupCoins(h.db, g.id, { coins: 25 }, null, "all");
    const { campaignId } = await emailAwardedMembers(h.db, relay.client, actionPublicId, null);
    const draft = relay.campaigns.get(campaignId)!;
    const [listId] = draft.segmentIds!;
    expect(relay.lists.get(listId!)!.name).toMatch(/^G\d+ 25 coins \d{4}-\d\d-\d\d \(got coins\)$/);
    expect(relay.emails(listId!)).toEqual([a.email, b.email].sort());
    expect(draft).toMatchObject({ audienceKind: "segments", subject: expect.stringMatching(/\S/), html: expect.stringContaining("25"), text: expect.stringContaining("25") });

    await h.db.update(s.users).set({ notifyEmail: false } as never).where(eq(s.users.id, b.id));
    await syncGroupsForUser(h.db, () => relay.client, b.id);
    expect(relay.emails(listId!)).toEqual([a.email]);
    expect((await syncAwardedList(h.db, relay.client, actionPublicId)).listId).toBe(listId);
  });
});
