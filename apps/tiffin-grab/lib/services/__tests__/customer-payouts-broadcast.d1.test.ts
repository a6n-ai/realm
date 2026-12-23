import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, like, sql } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { awardCustomerBroadcast } from "../customer-payouts.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

const ledger = (userId: string) => h.db.select().from(s.walletLedger).where(eq(s.walletLedger.userId, userId));
const seedCoins = (userId: string, coins: number) => h.db.insert(s.walletLedger).values({ userId, direction: "credit", sourceType: "seed", sourceId: `seed:${userId}`, coins } as never);
const outbox = async () => (await h.db.select().from(s.relayOutbox).where(like(s.relayOutbox.idempotencyKey, "broadcast:%"))).length;

describe("awardCustomerBroadcast", () => {
  it("pays 2000 customers in one batch: a wallet at the cap is skipped and gets no notice", async () => {
    await h.db.run(sql.raw(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 2000)
      INSERT INTO users (id, created_at, updated_at, name, email, email_verified, phone_verified, role, status, pin_attempts, password_set, is_anonymous, is_system, notify_email, notify_sms, locale, banned, bauth_created_at, bauth_updated_at)
      SELECT 'usr_bc' || i, 1, 1, 'Bc ' || i, 'bc' || i || '@example.com', 0, 0, 'user', 'active', 0, 0, 0, 0, 1, 0, 'en', 0, 1, 1 FROM n`));
    const ids = Array.from({ length: 2000 }, (_, i) => `usr_bc${i + 1}`);
    await seedCoins("usr_bc7", 100);
    const before = await outbox();

    const r = await awardCustomerBroadcast(h.db, "all", ids, 5, " Thanks ", null, { walletCap: async () => 100 });
    expect(r).toEqual({ awarded: 1999, coinsPerCustomer: 5, capped: 1 });
    expect(await ledger("usr_bc7")).toHaveLength(1);
    expect(await outbox() - before).toBe(1999);
    const [row] = await ledger("usr_bc1");
    expect(row).toMatchObject({ direction: "credit", sourceType: "manual_broadcast", coins: 5, memo: "Thanks" });
    expect(row!.sourceId).toMatch(/^broadcast:[0-9a-f-]{36}:usr_bc1$/);
    expect((await ledger("usr_bc2000"))).toHaveLength(1);
  }, 120_000);

  it("never pays or counts a customer visible does not reach", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    expect(await awardCustomerBroadcast(h.db, [a.org.id], [a.user.id, b.user.id], 3, undefined, null)).toEqual({ awarded: 1, coinsPerCustomer: 3, capped: 0 });
    expect(await ledger(b.user.id)).toHaveLength(0);
    expect((await ledger(a.user.id))[0]!.memo).toBe("Manual customer payout");
    expect(await awardCustomerBroadcast(h.db, [], [a.user.id], 3, undefined, null)).toMatchObject({ awarded: 0 });
    expect(await ledger(a.user.id)).toHaveLength(1);
  });

  it("a balance that moves between the read and the commit cannot push a wallet past the cap, and no notice is queued for it", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    await seedCoins(a.user.id, 5);
    await seedCoins(b.user.id, 5);
    const before = await outbox();
    // The cap is the last read before the commit: raise a's balance right then.
    const r = await awardCustomerBroadcast(h.db, "all", [a.user.id, b.user.id], 5, undefined, null, {
      walletCap: async () => { await seedCoins(a.user.id, 3); return 10; },
    });
    expect(r).toMatchObject({ awarded: 1, capped: 1 });
    expect(await ledger(a.user.id)).toHaveLength(2);
    expect(await ledger(b.user.id)).toHaveLength(2);
    expect(await outbox() - before).toBe(1);
  });

  it("no cap pays everyone, and a non-whole coin amount is refused", async () => {
    const a = await seedOrder(h.db, "active");
    expect(await awardCustomerBroadcast(h.db, "all", [a.user.id], 1000, undefined, null)).toMatchObject({ awarded: 1, capped: 0 });
    await expect(awardCustomerBroadcast(h.db, "all", [a.user.id], 1.5, undefined, null)).rejects.toThrow("whole number");
  });

  it("one request id pays and notifies once, whether the press is repeated or doubled", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const before = await outbox();
    const send = (requestId: string) => awardCustomerBroadcast(h.db, "all", [a.user.id, b.user.id], 7, undefined, null, { requestId });

    const first = await send("press-repeat-1");
    expect(await send("press-repeat-1")).toEqual(first);
    expect(first).toEqual({ awarded: 2, coinsPerCustomer: 7, capped: 0 });
    const [x, y] = await Promise.all([send("press-double-1"), send("press-double-1")]);
    expect(x).toEqual(y);
    expect(await ledger(a.user.id)).toHaveLength(2);
    expect(await outbox() - before).toBe(4);
    await expect(send("no spaces here")).rejects.toThrow("Invalid request id");
  });
});
