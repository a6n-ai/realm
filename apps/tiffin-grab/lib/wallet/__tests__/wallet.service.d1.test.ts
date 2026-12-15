import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import {
  activeRate,
  adjustCoins,
  earnSpendTotals,
  ledgerPage,
  moneyValue,
} from "../wallet.service.d1";
import { setMaxWalletBalance } from "../wallet-settings.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

const NOW = 1_800_000_000_000;

describe("wallet.service.d1", () => {
  it("resolves activeRate and moneyValue for a currency", async () => {
    await expect(activeRate(h.db, "CAD")).rejects.toThrow("No coin rate for CAD");
    expect(await moneyValue(h.db, 100, "CAD")).toBeNull();

    await h.db.insert(s.coinRate).values([
      { currency: "CAD", valuePerCoin: "0.0100", createdAt: NOW - 2000 },
      { currency: "CAD", valuePerCoin: "0.0250", createdAt: NOW - 1000 },
      { currency: "USD", valuePerCoin: "0.0500", createdAt: NOW },
    ] as never);

    expect(await activeRate(h.db, "CAD")).toBe(0.025);
    expect(await moneyValue(h.db, 200, "CAD")).toBe(5);
    expect(await activeRate(h.db, "USD")).toBe(0.05);
  });

  it("computes earnSpendTotals and ledgerPage excluding lapsed holds with filters and pagination", async () => {
    const a = await seedOrder(h.db, "active");
    await h.db.insert(s.walletLedger).values([
      { userId: a.user.id, direction: "credit", eventType: "order_activated", sourceType: "order", sourceId: `ord_${a.order.id}`, coins: 100, createdAt: NOW - 4000 },
      { userId: a.user.id, direction: "debit", sourceType: "redemption", sourceId: `red_live_${a.order.id}`, coins: 30, reservedUntil: NOW + 60_000, createdAt: NOW - 3000 },
      { userId: a.user.id, direction: "debit", sourceType: "redemption", sourceId: `red_exp_${a.order.id}`, coins: 90, reservedUntil: NOW - 1000, createdAt: NOW - 2000 },
      { userId: a.user.id, direction: "credit", sourceType: "manual_broadcast", sourceId: `bc_${a.user.id}`, coins: 20, createdAt: NOW - 1000 },
    ] as never);

    expect(await earnSpendTotals(h.db, a.user.id, NOW)).toEqual({ earned: 120, spent: 30 });

    const page1 = await ledgerPage(h.db, a.user.id, undefined, { page: 0, size: 2 }, NOW);
    expect(page1.total).toBe(3);
    expect(page1.items.map((x) => x.coins)).toEqual([20, 30]);

    const debits = await ledgerPage(
      h.db,
      a.user.id,
      { kind: "condition", field: "direction", operator: "eq", value: "debit" } as never,
      { page: 0, size: 10 },
      NOW,
    );
    expect(debits.total).toBe(1);
    expect(debits.items[0]!.coins).toBe(30);
  });

  it("adjustCoins enforces visible scope, cap, balance, idempotent sourceId, and stamps actor createdBy", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const [staff] = await h.db
      .insert(s.users)
      .values({ email: `adj_staff_${Date.now()}@example.com`, role: "admin", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never)
      .returning();

    // Fails closed when customer is outside visible scope
    await expect(adjustCoins(h.db, [], { userId: a.user.id, delta: 10, memo: "bonus" }, staff!.id, NOW)).rejects.toThrow("Customer not found");
    await expect(adjustCoins(h.db, [b.org.id], { userId: a.user.id, delta: 10, memo: "bonus" }, staff!.id, NOW)).rejects.toThrow("Customer not found");

    // The Coin Rate cap refuses a whole credit; adjustCoins takes no cap argument, so a caller cannot skip it
    await setMaxWalletBalance(h.db, 50);
    await expect(adjustCoins(h.db, [a.org.id], { userId: a.user.id, delta: 60, memo: "too much" }, staff!.id, NOW)).rejects.toThrow("Wallet cap exceeded");

    // Idempotent replay with sourceId credits once
    const first = await adjustCoins(h.db, [a.org.id], { userId: a.user.id, delta: 40, memo: "Goodwill", sourceId: "adj_req_1" }, staff!.id, NOW);
    const replay = await adjustCoins(h.db, [a.org.id], { userId: a.user.id, delta: 40, memo: "Goodwill", sourceId: "adj_req_1" }, staff!.id, NOW);
    expect(first).toEqual({ id: first.id, balance: 40 });
    expect(replay).toEqual(first);

    const rows = await h.db.select().from(s.walletLedger).where(eq(s.walletLedger.userId, a.user.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ createdBy: staff!.id, sourceType: "adjustment", sourceId: "adj_req_1", eventType: null });

    // Another customer reusing the same key still gets their own adjustment, and never the first customer's row
    const other = await adjustCoins(h.db, [b.org.id], { userId: b.user.id, delta: 10, memo: "Goodwill", sourceId: "adj_req_1" }, staff!.id, NOW);
    expect(other.id).not.toBe(first.id);
    expect(other.balance).toBe(10);
    expect(await adjustCoins(h.db, [a.org.id], { userId: a.user.id, delta: 1, memo: "check" }, staff!.id, NOW).then((r) => r.balance)).toBe(41);
    await setMaxWalletBalance(h.db, null);

    // Debit cannot overdraw, then valid debit succeeds
    await expect(adjustCoins(h.db, [a.org.id], { userId: a.user.id, delta: -42, memo: "clawback" }, staff!.id, NOW)).rejects.toThrow("Insufficient coins");
    const afterDebit = await adjustCoins(h.db, [a.org.id], { userId: a.user.id, delta: -15, memo: "correction" }, staff!.id, NOW);
    expect(afterDebit.balance).toBe(26);
  });
});
