import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { CompositionContext } from "@/lib/menu/meal-validation";
import type { SwapCategory } from "@/lib/menu/swap-rules";
import { applyDeliverySwap, removeDeliverySwap, type SwapEnv } from "../calendar/swaps";
import { NOW_2029, seedRows } from "./calendar-fixture";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const cat = (key: string, pickTu: number, over: Partial<SwapCategory> = {}): SwapCategory => ({ key, pickTu, unitType: "count", unitLabel: key, maxPicksPerTiffin: null, unitSize: key === "roti" ? 4 : 1, ...over });
const composition: CompositionContext = {
  labels: { rice: "Rice", roti: "Roti" },
  baseCounts: { rice: 1, roti: 8 },
  mealSizeItems: [
    { category: "rice", tuAmount: 1, maxTuAmount: 2, sortOrder: 0 },
    ...Array.from({ length: 8 }, (_, i) => ({ category: "roti", tuAmount: 0.25, maxTuAmount: null, sortOrder: i + 1 })),
  ],
  categories: new Map([["rice", cat("rice", 1)], ["roti", cat("roti", 0.25)]]),
};
const env: SwapEnv = {
  pairRule: async (_o, from, to) => (from === "roti" && to === "rice" ? { overrides: [], naturalFallback: true, receivesMissing: false } : null),
  composition: async () => composition,
};
const swaps = (deliveryId: string) => h.db.select().from(s.deliveryCategorySwaps).where(eq(s.deliveryCategorySwaps.deliveryId, deliveryId));
const acts = (orderId: string) => h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, orderId));
const apply = (id: string, picks = 4, o: { forDate?: string } = {}) => applyDeliverySwap(h.db, id, "roti", "rice", picks, "usr_x", env, { ...o, now: NOW_2029 });

describe("category swaps on the calendar", () => {
  it("applies a valid swap with its quantities snapshotted, and logs it", async () => {
    const { order, rows: [mon] } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await apply(mon!.id);
    const [w] = await swaps(mon!.id);
    expect(w).toMatchObject({ fromCategory: "roti", toCategory: "rice", qtyFrom: 4, qtyTo: 1, forDate: null, organizationId: order.organizationId });
    expect((await acts(order.id)).find((a) => a.type === "category_swap_applied")!.note).toBe("4 roti → 1 rice (eat 2030-01-07)");
  });

  it("refuses what the options would not offer, writing nothing", async () => {
    const { order, rows: [mon, locked, held] } = await seedRows(h.db, [{ date: "2030-01-07" }, { date: "2030-01-08", cutoffAt: Date.UTC(2029, 10, 1) }, { date: "2030-01-09", status: "skipped" }]);
    await expect(apply(mon!.id, 8)).rejects.toThrow(/maximum Rice/i);
    await expect(applyDeliverySwap(h.db, mon!.id, "rice", "roti", 1, null, env, { now: NOW_2029 })).rejects.toThrow(/can't be swapped/);
    await expect(apply(mon!.id, 0)).rejects.toThrow(/positive whole number/);
    await expect(apply(mon!.id, 4, { forDate: "2030-01-20" })).rejects.toThrow(/doesn't cover that day/);
    await expect(apply(locked!.id)).rejects.toThrow(/locked/);
    await expect(apply(held!.id)).rejects.toThrow(/Cannot swap on a skipped delivery/);
    await h.db.update(s.orders).set({ trialLength: 1 }).where(eq(s.orders.id, order.id));
    await expect(apply(mon!.id)).rejects.toThrow(/trial/);
    expect(await swaps(mon!.id)).toHaveLength(0);
  });

  it("a swap for one eating day of a trip is stored with that day; removing needs that day to match", async () => {
    const { rows: [fri] } = await seedRows(h.db, [{ date: "2030-01-11", covers: ["2030-01-11", "2030-01-12"], units: 2 }]);
    await apply(fri!.id, 4, { forDate: "2030-01-12" });
    const [w] = await swaps(fri!.id);
    expect(w!.forDate).toBe("2030-01-12");
    await expect(removeDeliverySwap(h.db, fri!.id, w!.id, null, env, { forDate: "2030-01-11", now: NOW_2029 })).rejects.toThrow(/not found on that day/);
    await removeDeliverySwap(h.db, fri!.id, w!.id, null, env, { forDate: "2030-01-12", now: NOW_2029 });
    expect(await swaps(fri!.id)).toHaveLength(0);
  });

  it("removes a swap with a log line, and refuses one that is not on this delivery", async () => {
    const { order, rows: [mon] } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await apply(mon!.id);
    const [w] = await swaps(mon!.id);
    await removeDeliverySwap(h.db, mon!.id, w!.id, "usr_x", env, { now: NOW_2029 });
    expect(await swaps(mon!.id)).toHaveLength(0);
    expect((await acts(order.id)).find((a) => a.type === "category_swap_removed")!.note).toBe("Removed roti → rice");
    await expect(removeDeliverySwap(h.db, mon!.id, w!.id, null, env, { now: NOW_2029 })).rejects.toThrow(/Swap not found/);
  });

  it("two simultaneous identical swaps cannot both pass the rice limit", async () => {
    const { rows: [mon] } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const res = await Promise.allSettled([apply(mon!.id), apply(mon!.id), apply(mon!.id)]);
    // base 1 rice + 1 per swap, max 2: exactly one swap fits
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await swaps(mon!.id)).toHaveLength(1);
  });
});
