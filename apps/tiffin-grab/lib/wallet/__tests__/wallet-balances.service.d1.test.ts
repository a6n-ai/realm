import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { currentRate, customerWalletStats, latestCoinRateValue, listWalletBalances, saveCoinRate, walletBalanceStats } from "../wallet-balances.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

let seq = 0;
const uid = (p: string) => `${p}_${Date.now().toString(36)}_${(seq += 1)}`;
const NOW = 1_800_000_000_000;

describe("coin rate", () => {
  it("returns null before any rate exists, then returns the newest appended rate", async () => {
    expect(await latestCoinRateValue(h.db)).toBeNull();
    expect(await currentRate(h.db)).toBeNull();

    let evicted = false;
    await saveCoinRate(h.db, "CAD", 0.01, { now: NOW - 2000, evictCache: async () => { evicted = true; } });
    expect(evicted).toBe(true);
    await saveCoinRate(h.db, "CAD", 0.025, { now: NOW - 1000 });

    expect(await latestCoinRateValue(h.db)).toBe("0.0250");
    expect(await currentRate(h.db)).toBe(0.025);
  });
});

describe("wallet balances & stats", () => {
  it("computes stats and lists with holds, exclusions, search, filters, sorting and org visibility", async () => {
    await saveCoinRate(h.db, "CAD", 0.01, { now: NOW });

    const a1 = await seedOrder(h.db, "active");
    const b1 = await seedOrder(h.db, "active");
    const [custA2] = await h.db.insert(s.users).values({ email: "zoe.bal@example.com", name: "Zoe Zero", phone: "4165550101", role: "user", status: "active", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning();
    await h.db.insert(s.member).values({ organizationId: a1.org.id, userId: custA2!.id, role: "user" } as never);
    const [staff] = await h.db.insert(s.users).values({ email: `${uid("stf")}@example.com`, name: "Admin", role: "admin", status: "active", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning();
    await h.db.insert(s.member).values({ organizationId: a1.org.id, userId: staff!.id, role: "admin" } as never);
    const [deleted] = await h.db.insert(s.users).values({ email: `${uid("del")}@example.com`, name: "Deleted", role: "user", status: "deleted", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning();
    await h.db.insert(s.member).values({ organizationId: a1.org.id, userId: deleted!.id, role: "user" } as never);

    await h.db.update(s.users).set({ name: "Amy Positive", email: "amy.pos@example.com", phone: "4165550100" }).where(eq(s.users.id, a1.user.id));

    await h.db.insert(s.walletLedger).values([
      // a1: +100, -20 live hold -> balance 80, earned 100, redeemed 20; lapsed hold -50 does NOT count
      { userId: a1.user.id, direction: "credit", sourceType: "order", sourceId: uid("ord"), coins: 100, createdAt: NOW - 4000 },
      { userId: a1.user.id, direction: "debit", sourceType: "redemption", sourceId: uid("red"), coins: 20, reservedUntil: NOW + 60_000, createdAt: NOW - 3000 },
      { userId: a1.user.id, direction: "debit", sourceType: "redemption", sourceId: uid("exp"), coins: 50, reservedUntil: NOW - 1000, createdAt: NOW - 2000 },
      // custA2: +30, -30 permanent -> balance 0
      { userId: custA2!.id, direction: "credit", sourceType: "order", sourceId: uid("ord"), coins: 30, createdAt: NOW - 3500 },
      { userId: custA2!.id, direction: "debit", sourceType: "redemption", sourceId: uid("red"), coins: 30, createdAt: NOW - 2500 },
      // staff and deleted user: must never appear
      { userId: staff!.id, direction: "credit", sourceType: "seed", sourceId: uid("stf"), coins: 500, createdAt: NOW - 1000 },
      { userId: deleted!.id, direction: "credit", sourceType: "seed", sourceId: uid("del"), coins: 500, createdAt: NOW - 1000 },
      // b1 in hidden org: must be excluded for [a1.org.id]
      { userId: b1.user.id, direction: "credit", sourceType: "order", sourceId: uid("b1"), coins: 900, createdAt: NOW - 1000 },
    ] as never);

    // Future range.to clamps to NOW, so live hold stays deducted!
    const range = { from: NOW - 10_000, to: NOW + 1_000_000 };
    const stats = await walletBalanceStats(h.db, [a1.org.id], range, NOW);
    expect(stats).toEqual({ outstanding: 80, value: 0.8, walletsWithBalance: 1, earned: 130, redeemed: 50 });

    const allRows = await listWalletBalances(h.db, [a1.org.id], { sort: { column: "balance", dir: "desc" }, page: { page: 0, size: 10 }, range }, NOW);
    expect(allRows.total).toBe(2);
    expect(allRows.rows.map((r) => [r.publicId, r.balance, r.value, r.earned, r.redeemed])).toEqual([
      [a1.user.id, 80, 0.8, 100, 20],
      [custA2!.id, 0, 0, 30, 30],
    ]);

    const hasOnly = await listWalletBalances(h.db, [a1.org.id], { filter: "has", sort: { column: "customer", dir: "asc" }, page: { page: 0, size: 10 }, range }, NOW);
    expect(hasOnly.rows.map((r) => r.publicId)).toEqual([a1.user.id]);

    const zeroOnly = await listWalletBalances(h.db, [a1.org.id], { filter: "zero", sort: { column: "customer", dir: "asc" }, page: { page: 0, size: 10 }, range }, NOW);
    expect(zeroOnly.rows.map((r) => r.publicId)).toEqual([custA2!.id]);

    const search = await listWalletBalances(h.db, [a1.org.id], { q: "ZOE ZERO", sort: { column: "last", dir: "desc" }, page: { page: 0, size: 10 }, range }, NOW);
    expect(search.rows.map((r) => r.publicId)).toEqual([custA2!.id]);

    // Empty scope fails closed
    expect(await listWalletBalances(h.db, [], { sort: { column: "balance", dir: "desc" }, page: { page: 0, size: 10 }, range }, NOW)).toEqual({ rows: [], total: 0 });
    expect(await walletBalanceStats(h.db, [], range, NOW)).toEqual({ outstanding: 0, value: 0, walletsWithBalance: 0, earned: 0, redeemed: 0 });

    // customerWalletStats
    expect(await customerWalletStats(h.db, a1.user.id, "all", NOW)).toEqual({ balance: 80, earned: 100, redeemed: 20, last: NOW - 3000, rate: 0.01, value: 0.8 });
    expect(await customerWalletStats(h.db, b1.user.id, [a1.org.id], NOW)).toEqual({ balance: 0, earned: 0, redeemed: 0, last: null, rate: 0.01, value: 0 });
  });
});
