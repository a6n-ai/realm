import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import * as g from "../customer-groups.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

let n = 0;
const user = async (over: Record<string, unknown> = {}) => {
  const [u] = await h.db.insert(s.users).values({ email: `g${Date.now().toString(36)}${(n += 1)}@example.com`, name: `Cust ${n}`, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date(), ...over } as never).returning();
  return u!;
};
const users = (k: number) => Promise.all(Array.from({ length: k }, () => user()));
const members = async (id: string) => (await h.db.select().from(s.customerGroupMembers).where(eq(s.customerGroupMembers.groupId, id))).map((m) => m.userId).sort();
const ledger = (userId: string) => h.db.select().from(s.walletLedger).where(eq(s.walletLedger.userId, userId));

describe("members", () => {
  it("creates the group with every member, dedupes ids, and asks the list sync for a warning", async () => {
    const us = await users(3);
    const syncList = vi.fn(async () => "Saved, but the email list could not be updated yet.");
    const r = await g.createCustomerGroup(h.db, { name: "VIPs", filters: { a: 1 }, userIds: [us[0]!.id, us[1]!.id, us[1]!.id, us[2]!.id] }, us[0]!.id, { syncList });
    expect(r.warning).toMatch(/email list/);
    expect(syncList).toHaveBeenCalledWith(r.publicId);
    expect(await members(r.publicId)).toEqual(us.map((u) => u.id).sort());
    expect((await g.findCustomerGroup(h.db, r.publicId))).toEqual({ publicId: r.publicId, name: "VIPs", memberCount: 3 });
    await expect(g.createCustomerGroup(h.db, { name: "x", filters: {}, userIds: [] }, null)).rejects.toThrow("Pick at least one customer");
  });

  it("add ignores existing members and recounts; remove recounts", async () => {
    const [a, b, c] = await users(3);
    const { publicId } = await g.createCustomerGroup(h.db, { name: "G", filters: {}, userIds: [a!.id] }, null);
    await g.addGroupMembers(h.db, publicId, [a!.id, b!.id, c!.id]);
    expect(await members(publicId)).toHaveLength(3);
    expect((await g.findCustomerGroup(h.db, publicId))!.memberCount).toBe(3);
    await g.removeGroupMember(h.db, publicId, b!.id);
    expect((await g.findCustomerGroup(h.db, publicId))!.memberCount).toBe(2);
    await expect(g.addGroupMembers(h.db, "cgg_nope", [a!.id])).rejects.toThrow("Group not found");
  });

  it("a member list far past the 100-param limit lands in one batch", async () => {
    const us = await users(250);
    const { publicId } = await g.createCustomerGroup(h.db, { name: "Big", filters: {}, userIds: us.map((u) => u.id) }, null);
    expect(await members(publicId)).toHaveLength(250);
  }, 30_000);
});

describe("giving coins", () => {
  it("credits every member with a grant source, records the action, and shows in history, stats and members", async () => {
    const [a, b] = await users(2);
    const { publicId } = await g.createCustomerGroup(h.db, { name: "Gift", filters: {}, userIds: [a!.id, b!.id] }, null);
    const now = Date.now();
    const r = await g.giveGroupCoins(h.db, publicId, { coins: 25, memo: " Thanks " }, a!.id, { now });
    expect(r).toMatchObject({ awarded: 2, capped: 0 });
    const rows = await ledger(a!.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ direction: "credit", sourceType: "manual_broadcast", sourceId: `grant:${r.actionPublicId}:${a!.id}`, coins: 25, memo: "Thanks", createdBy: a!.id, createdAt: now });

    const range = { from: now - 1000, to: now + 1000 };
    const hist = await g.giveHistoryRows(h.db, { range, sort: { column: "when", dir: "desc" }, page: { page: 0, size: 10 }, group: publicId });
    expect(hist.total).toBe(2);
    expect(hist.rows[0]).toMatchObject({ type: "group", group: "Gift", groupPublicId: publicId, coins: 25, givenBy: a!.name });
    expect(await g.giveHistoryRows(h.db, { range, type: "one", sort: { column: "coins", dir: "asc" }, page: { page: 0, size: 10 } })).toMatchObject({ total: 0 });
    expect((await g.giveHistoryRows(h.db, { range, q: b!.email!, sort: { column: "customer", dir: "asc" }, page: { page: 0, size: 10 } })).total).toBe(1);
    expect(await g.giveCoinsStats(h.db, range)).toMatchObject({ coinsGiven: 50, customersRewarded: 2, grants: 1 });
    expect(await g.customerGroupStats(h.db, range, { wallet: true })).toMatchObject({ coinsViaGroups: 50, actions: 1, emailsSent: 0 });
    expect((await g.customerGroupStats(h.db, range, { wallet: false })).coinsViaGroups).toBe(0);
    expect((await g.giveFilterOptions(h.db)).givers.map((x) => x.value)).toContain(a!.id);

    const detail = await g.getCustomerGroup(h.db, publicId, { wallet: true, finance: false }, { now: now + 1, payoutStats: async (ids) => new Map(ids.map((id) => [id, { revenue: "9.00", firstOrderDate: "2026-01-01", lastTiffin: null }])) });
    expect(detail!.members.map((m) => [m.coins, m.revenue, m.firstOrderDate])).toEqual([[25, "0", "2026-01-01"], [25, "0", "2026-01-01"]]);
    expect(detail!.group).toMatchObject({ name: "Gift", memberCount: 2, lastAction: { kind: "coins" } });
    const actions = await g.listGroupActions(h.db, publicId, { wallet: true });
    expect(actions.map((x) => x.kind)).toEqual(["coins"]);
    expect(await g.listGroupActions(h.db, publicId, { wallet: false })).toEqual([]);
    expect(g.groupStats(detail!, actions, { wallet: true })).toMatchObject({ coinsGiven: 50, actionsRun: 1 });
    const csv = await g.groupMembersCsv(h.db, publicId, { finance: true });
    expect(csv.split("\r\n")[0]).toBe("Name,Email,Phone,Revenue,Ordering since,Last tiffin");
    expect(await g.getCoinsActionMembers(h.db, r.actionPublicId)).toHaveLength(2);
    expect((await g.giveHistoryCsv(h.db, { range, sort: { column: "when", dir: "desc" } }, "America/Toronto"))).toMatchObject({ ok: true });
  });

  it("members over the wallet cap are recorded as capped and get no credit", async () => {
    const [rich, poor] = await users(2);
    await h.db.insert(s.walletLedger).values({ userId: rich!.id, direction: "credit", sourceType: "x", sourceId: `x${n}`, coins: 90, memo: "m" } as never);
    const { publicId } = await g.createCustomerGroup(h.db, { name: "Cap", filters: {}, userIds: [rich!.id, poor!.id] }, null);
    const r = await g.giveGroupCoins(h.db, publicId, { coins: 20 }, null, { walletCap: async () => 100 });
    expect(r).toMatchObject({ awarded: 1, capped: 1 });
    expect(await ledger(rich!.id)).toHaveLength(1);
    expect((await ledger(poor!.id))[0]).toMatchObject({ coins: 20, memo: "Manual customer payout" });
    expect(await g.getCoinsActionMembers(h.db, r.actionPublicId)).toEqual(expect.arrayContaining([expect.objectContaining({ publicId: rich!.id, status: "capped" }), expect.objectContaining({ publicId: poor!.id, status: "awarded" })]));
  });

  it("refuses zero coins, an empty group, an unknown group and a non-coins action", async () => {
    const { publicId } = await g.createCustomerGroup(h.db, { name: "E", filters: {}, userIds: [(await user()).id] }, null);
    await h.db.delete(s.customerGroupMembers).where(eq(s.customerGroupMembers.groupId, publicId));
    await expect(g.giveGroupCoins(h.db, publicId, { coins: 0 }, null)).rejects.toThrow("at least 1");
    await expect(g.giveGroupCoins(h.db, publicId, { coins: 5 }, null)).rejects.toThrow("no members");
    await expect(g.giveGroupCoins(h.db, "cgg_nope", { coins: 5 }, null)).rejects.toThrow("Group not found");
    await g.recordCouponGroupAction(h.db, publicId, "SAVE10", null);
    const [a] = await h.db.select().from(s.customerGroupActions).where(eq(s.customerGroupActions.groupId, publicId));
    await expect(g.coinsAction(h.db, a!.id)).rejects.toThrow("Action not found");
  });

  it("a big grant credits everyone once, in one batch", async () => {
    await h.db.run(sql.raw(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1200)
      INSERT INTO users (id, created_at, updated_at, name, email, email_verified, phone_verified, role, status, pin_attempts, password_set, is_anonymous, is_system, notify_email, notify_sms, locale, banned, bauth_created_at, bauth_updated_at)
      SELECT 'usr_big' || i, 1, 1, 'Big ' || i, 'big' || i || '@example.com', 0, 0, 'user', 'active', 0, 0, 0, 0, 1, 0, 'en', 0, 1, 1 FROM n`));
    const us = Array.from({ length: 1200 }, (_, i) => ({ id: `usr_big${i + 1}` }));
    const { publicId } = await g.createCustomerGroup(h.db, { name: "Many", filters: {}, userIds: us.map((u) => u.id) }, null);
    expect(await members(publicId)).toHaveLength(1200);
    const r = await g.giveGroupCoins(h.db, publicId, { coins: 1 }, null);
    expect(r.awarded).toBe(1200);
    expect((await ledger(us[0]!.id)).length + (await ledger(us[1199]!.id)).length).toBe(2);
    const [a] = await h.db.select().from(s.customerGroupActions).where(eq(s.customerGroupActions.id, r.actionPublicId));
    expect((a!.result as { awardedUserIds: string[] }).awardedUserIds).toHaveLength(1200);
  }, 60_000);
});

describe("lists and Relay helpers", () => {
  it("lists with search and range, adds campaign rows for the contact list, and claims the list id once", async () => {
    const u = await user();
    const { publicId } = await g.createCustomerGroup(h.db, { name: "Zeta searchable", filters: {}, userIds: [u.id] }, u.id, { now: 5_000 });
    expect((await g.listCustomerGroups(h.db, { page: 0, size: 5, q: "zeta searchable" })).rows[0]).toMatchObject({ publicId, createdBy: u.name, lastAction: null });
    expect((await g.listCustomerGroups(h.db, { page: 0, size: 5, q: "zeta searchable", range: { from: 6_000, to: 9_000 } })).total).toBe(0);
    expect((await g.searchCustomerGroups(h.db, "zeta searchable")).map((x) => x.publicId)).toEqual([publicId]);

    expect(await g.claimGroupContactList(h.db, publicId, null, "lst_1")).toBe(true);
    expect(await g.claimGroupContactList(h.db, publicId, null, "lst_2")).toBe(false);
    expect(await g.claimGroupContactList(h.db, publicId, "lst_1", "lst_3")).toBe(true);
    await g.recordEmailAction(h.db, publicId, { listPublicId: "lst_3" }, "cmp_1", u.id);
    const campaignsTargeting = async () => [{ publicId: "cmp_1", name: "Dup", status: "sent", createdAt: 1, scheduledAt: null, sentAt: 2 }, { publicId: "cmp_2", name: "Other", status: "draft", createdAt: 3, scheduledAt: null, sentAt: null }];
    const acts = await g.listGroupActions(h.db, publicId, { wallet: true }, { campaignsTargeting });
    expect(acts.map((a) => [a.kind, a.publicId === "cmp_2"])).toEqual(expect.arrayContaining([["email", false], ["campaign", true]]));
    expect(acts.filter((a) => a.result.campaignPublicId === "cmp_1")).toHaveLength(1);

    const off = await user({ notifyEmail: false });
    const gone = await user({ status: "deleted" });
    await g.addGroupMembers(h.db, publicId, [off.id, gone.id]);
    expect((await g.emailableMembers(h.db, publicId)).map((m) => m.email)).toEqual([u.email]);
  });
});
