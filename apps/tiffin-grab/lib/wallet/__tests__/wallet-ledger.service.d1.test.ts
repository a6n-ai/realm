import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { walletLedgerRows, walletLedgerStats } from "../wallet-ledger.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

let seq = 0;
const uid = (p: string) => `${p}_${Date.now().toString(36)}_${(seq += 1)}`;
const NOW = 1_800_000_000_000;

describe("walletLedgerStats & walletLedgerRows", () => {
  it("computes stats, resolves action & legacy group grants, filters, sorts and scopes by visible orgs", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const [actor] = await h.db.insert(s.users).values({ email: `${uid("act")}@example.com`, name: "Alice Staff", role: "admin", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning();

    const [grpNew] = await h.db.insert(s.customerGroups).values({ name: "VIP New", filters: {} } as never).returning();
    const [act] = await h.db.insert(s.customerGroupActions).values({ groupId: grpNew!.id, kind: "coins" } as never).returning();
    const [grpLegacy] = await h.db.insert(s.customerGroups).values({ name: "VIP Legacy", filters: {} } as never).returning();

    await h.db.insert(s.walletLedger).values([
      { userId: a.user.id, orderId: a.order.id, direction: "credit", eventType: "order_activated", sourceType: "order", sourceId: a.order.id, coins: 40, memo: "Earned on plan", createdBy: actor!.id, createdAt: NOW - 5000 },
      { userId: a.user.id, direction: "credit", sourceType: "manual_broadcast", sourceId: `grant:${act!.id}:${a.user.id}`, coins: 15, memo: "Group bonus", createdBy: actor!.id, createdAt: NOW - 4000 },
      { userId: a.user.id, direction: "credit", sourceType: "manual_broadcast", sourceId: `grant:${grpLegacy!.id}`, coins: 10, memo: "Legacy gift", createdAt: NOW - 3000 },
      { userId: a.user.id, orderId: a.order.id, direction: "debit", sourceType: "redemption", sourceId: uid("live"), coins: 5, reservedUntil: NOW + 60_000, memo: "Live hold", createdAt: NOW - 2000 },
      // Lapsed hold: excluded from stats and rows
      { userId: a.user.id, orderId: a.order.id, direction: "debit", sourceType: "redemption", sourceId: uid("lapsed"), coins: 99, reservedUntil: NOW - 100, memo: "Lapsed hold", createdAt: NOW - 1000 },
      // The same customer's entry on another client's order stays hidden.
      { userId: a.user.id, orderId: b.order.id, direction: "credit", sourceType: "order", sourceId: uid("cross"), coins: 300, memo: "Other client", createdAt: NOW - 500 },
      // Hidden org b
      { userId: b.user.id, orderId: b.order.id, direction: "credit", eventType: "order_activated", sourceType: "order", sourceId: b.order.id, coins: 200, memo: "Hidden", createdAt: NOW - 1000 },
    ] as never);

    const stats = await walletLedgerStats(h.db, [a.org.id], { from: NOW - 10_000, to: NOW }, NOW);
    expect(stats).toEqual({ agg: { earned: 65, spent: 5, entries: 4, wallets: 1 } });
    expect(await walletLedgerStats(h.db, [], { from: 0, to: NOW }, NOW)).toEqual({ agg: { earned: 0, spent: 0, entries: 0, wallets: 0 } });

    const all = await walletLedgerRows(h.db, [a.org.id], { sort: { column: "time", dir: "asc" }, page: { page: 0, size: 10 } }, NOW);
    expect(all.total).toBe(4);
    expect(all.rows[0]).toMatchObject({ coins: 40, orderPublicId: a.order.id, actorName: "Alice Staff", groupName: null });
    expect(all.rows[1]).toMatchObject({ coins: 15, groupName: "VIP New", groupPublicId: grpNew!.id, actorName: "Alice Staff" });
    expect(all.rows[2]).toMatchObject({ coins: 10, groupName: "VIP Legacy", groupPublicId: grpLegacy!.id });
    expect(all.rows[3]).toMatchObject({ coins: 5, direction: "debit" });

    // Case-insensitive search across order id, memo, eventType
    expect((await walletLedgerRows(h.db, [a.org.id], { q: a.order.id.toUpperCase(), sort: { column: "coins", dir: "desc" }, page: { page: 0, size: 10 } }, NOW)).total).toBe(2);
    expect((await walletLedgerRows(h.db, [a.org.id], { q: "group bonus", sort: { column: "memo", dir: "asc" }, page: { page: 0, size: 10 } }, NOW)).total).toBe(1);
    expect((await walletLedgerRows(h.db, [a.org.id], { direction: "debit", sourceType: "redemption", userId: a.user.id, sort: { column: "user", dir: "asc" }, page: { page: 0, size: 10 } }, NOW)).total).toBe(1);

    // Empty visibility fails closed
    expect(await walletLedgerRows(h.db, [], { sort: { column: "time", dir: "desc" }, page: { page: 0, size: 10 } }, NOW)).toEqual({ rows: [], total: 0 });
  });
});
