import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { NOW_2029, seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";
import { applyDeliverySwap, removeDeliverySwap } from "../category-swaps.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

/** A size of 1 rice (max 2 TU) and 8 roti at 0.25 TU, a roti to rice pair and a rice dish on the plan. */
async function seedMenu(dates = [{ date: "2030-01-07" }] as Parameters<typeof seedRows>[1]) {
  const seeded = await seedRows(h.db, dates);
  const { order } = seeded;
  const k = order.id.slice(-6);
  const [rice, roti] = await h.db.insert(s.dishCategories).values([
    { key: `rice${k}`, label: "Rice", enabled: true, sortOrder: 1, tuUnitType: "count", tuUnitSize: "1.00", tuUnitLabel: "unit" },
    { key: `roti${k}`, label: "Roti", enabled: true, sortOrder: 2, tuUnitType: "count", tuUnitSize: "4.00", tuUnitLabel: "roti" },
  ] as never).returning();
  await h.db.insert(s.categoryPlans).values([rice!, roti!].map((c) => ({ categoryId: c.id, planId: order.planId })) as never);
  await h.db.insert(s.mealSizeItems).values([
    { mealSizeId: order.mealSizeId, planId: order.planId, name: "Rice", category: rice!.key, tuAmount: "1.00", maxTuAmount: "2.00", sortOrder: 0 },
    ...Array.from({ length: 8 }, (_, i) => ({ mealSizeId: order.mealSizeId, planId: order.planId, name: "Roti", category: roti!.key, tuAmount: "0.25", sortOrder: i + 1 })),
  ] as never);
  await h.db.insert(s.dishes).values({ name: `Rice dish ${k}`, planId: order.planId, category: rice!.key } as never);
  await h.db.insert(s.categorySwapPairs).values({ fromCategoryId: roti!.id, toCategoryId: rice!.id, planId: order.planId } as never);
  return { ...seeded, rice: rice!.key, roti: roti!.key };
}
const swaps = (deliveryId: string) => h.db.select().from(s.deliveryCategorySwaps).where(eq(s.deliveryCategorySwaps.deliveryId, deliveryId));

describe("category swaps through the menu wrapper (real menu facts)", () => {
  it("applies and removes a swap with the pair rule and composition read from the tables", async () => {
    const m = await seedMenu();
    const id = m.rows[0]!.id;
    await applyDeliverySwap(h.db, id, m.roti, m.rice, 4, "usr_x", undefined, undefined, NOW_2029);
    expect(await swaps(id)).toEqual([expect.objectContaining({ fromCategory: m.roti, toCategory: m.rice, qtyFrom: 4, qtyTo: 1, forDate: null })]);
    const acts = await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, m.order.id));
    expect(acts.find((a) => a.type === "category_swap_applied")!.note).toBe(`4 ${m.roti} → 1 ${m.rice} (eat 2030-01-07)`);

    // Rice is at its 2 TU cap, so the same swap again is refused and writes nothing.
    await expect(applyDeliverySwap(h.db, id, m.roti, m.rice, 4, null, undefined, undefined, NOW_2029)).rejects.toThrow(/maximum/i);
    expect(await swaps(id)).toHaveLength(1);

    const [w] = await swaps(id);
    await removeDeliverySwap(h.db, id, w!.id, "usr_x", undefined, NOW_2029);
    expect(await swaps(id)).toHaveLength(0);
    await expect(removeDeliverySwap(h.db, id, w!.id, null, undefined, NOW_2029)).rejects.toThrow(/Swap not found/);
  });

  it("refuses a pair the plan has no rule for, a bad count and a day the trip does not cover", async () => {
    const m = await seedMenu();
    const id = m.rows[0]!.id;
    await expect(applyDeliverySwap(h.db, id, m.rice, m.roti, 1, null, undefined, undefined, NOW_2029)).rejects.toThrow(/can't be swapped/);
    await expect(applyDeliverySwap(h.db, id, m.roti, m.rice, 0, null, undefined, undefined, NOW_2029)).rejects.toThrow(/positive whole number/);
    await expect(applyDeliverySwap(h.db, id, m.roti, m.rice, 4, null, "2030-01-20", undefined, NOW_2029)).rejects.toThrow(/doesn't cover that day/);
    expect(await swaps(id)).toHaveLength(0);
  });

  it("a swap for one eating day of a trip keeps that day", async () => {
    const m = await seedMenu([{ date: "2030-01-11", covers: ["2030-01-11", "2030-01-12"], units: 2 }]);
    const id = m.rows[0]!.id;
    await applyDeliverySwap(h.db, id, m.roti, m.rice, 4, null, "2030-01-12", undefined, NOW_2029);
    const [w] = await swaps(id);
    expect(w!.forDate).toBe("2030-01-12");
    await expect(removeDeliverySwap(h.db, id, w!.id, null, "2030-01-11", NOW_2029)).rejects.toThrow(/not found on that day/);
    await removeDeliverySwap(h.db, id, w!.id, null, "2030-01-12", NOW_2029);
    expect(await swaps(id)).toHaveLength(0);
  });
});
