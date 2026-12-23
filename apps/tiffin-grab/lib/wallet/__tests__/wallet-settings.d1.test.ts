import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import {
  getCoinEarnPct,
  getMaxCoinPctOfSubtotal,
  getMaxCoinRedeemPctOfBalance,
  getMaxWalletBalance,
  setCoinEarnPct,
  setMaxCoinPctOfSubtotal,
  setMaxCoinRedeemPctOfBalance,
  setMaxWalletBalance,
} from "../wallet-settings.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("wallet-settings.d1", () => {
  it("returns defaults before an app row exists, validates inputs, and stamps actor on updates", async () => {
    expect(await getMaxWalletBalance(h.db)).toBeNull();
    expect(await getMaxCoinRedeemPctOfBalance(h.db)).toBeNull();
    expect(await getMaxCoinPctOfSubtotal(h.db)).toBeNull();
    expect(await getCoinEarnPct(h.db)).toBe(0);

    await expect(setMaxCoinPctOfSubtotal(h.db, 101)).rejects.toThrow("Coin limit must be a whole percent between 0 and 100");
    await expect(setMaxCoinPctOfSubtotal(h.db, 12.5)).rejects.toThrow("Coin limit must be a whole percent between 0 and 100");
    await expect(setCoinEarnPct(h.db, 2.555)).rejects.toThrow("Earn rate must be a percent between 0 and 100 with at most 2 decimals");
    await expect(setCoinEarnPct(h.db, -1)).rejects.toThrow("Earn rate must be a percent between 0 and 100 with at most 2 decimals");

    const [actor] = await h.db
      .insert(s.users)
      .values({ email: `ws_staff_${Date.now()}@example.com`, role: "admin", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never)
      .returning();

    await setMaxWalletBalance(h.db, 5000, actor!.id);
    await setMaxCoinRedeemPctOfBalance(h.db, 75, actor!.id);
    await setMaxCoinPctOfSubtotal(h.db, 25, actor!.id);
    await setCoinEarnPct(h.db, 2.5, actor!.id);

    expect(await getMaxWalletBalance(h.db)).toBe(5000);
    expect(await getMaxCoinRedeemPctOfBalance(h.db)).toBe(75);
    expect(await getMaxCoinPctOfSubtotal(h.db)).toBe(25);
    expect(await getCoinEarnPct(h.db)).toBe(2.5);

    const [row] = await h.db.select().from(s.app).limit(1);
    expect(row!.createdBy).toBe(actor!.id);
    expect(row!.updatedBy).toBe(actor!.id);

    await setMaxWalletBalance(h.db, null, actor!.id);
    expect(await getMaxWalletBalance(h.db)).toBeNull();
  });
});
