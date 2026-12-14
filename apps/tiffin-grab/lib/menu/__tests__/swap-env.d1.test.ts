import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { Calendar } from "@/lib/deliveries/calendar/calendar";
import { applyDeliverySwap } from "@/lib/deliveries/calendar/swaps";
import { NOW_2029, seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";
import { d1SwapEnv } from "../swap-env.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

/** A size of 1 rice (max 2 TU) and 8 roti at 0.25 TU, with a roti to rice pair and a rice dish on the plan. */
async function seedMenu() {
  const seeded = await seedRows(h.db, [{ date: "2030-01-07" }]);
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

describe("d1SwapEnv", () => {
  it("builds the composition and the pair rule from the tables, and a swap applies through it", async () => {
    const m = await seedMenu();
    const env = d1SwapEnv(h.db);
    const o = (await Calendar.load(h.db, m.order.id, NOW_2029))!.order;
    const comp = await env.composition(o);
    expect(comp.baseCounts).toEqual({ [m.rice]: 1, [m.roti]: 8 });
    expect(comp.categories.get(m.roti)).toMatchObject({ pickTu: 0.25, unitSize: 4, unitLabel: "roti" });
    expect(comp.categories.get(m.rice)).toMatchObject({ pickTu: 1 });
    expect(await env.pairRule(o, m.roti, m.rice)).toMatchObject({ naturalFallback: true, receivesMissing: false });
    expect(await env.pairRule(o, m.rice, m.roti)).toBeNull();

    await applyDeliverySwap(h.db, m.rows[0]!.id, m.roti, m.rice, 4, null, env, { now: NOW_2029 });
    const [w] = await h.db.select().from(s.deliveryCategorySwaps).where(eq(s.deliveryCategorySwaps.deliveryId, m.rows[0]!.id));
    expect(w).toMatchObject({ qtyFrom: 4, qtyTo: 1 });
    await expect(applyDeliverySwap(h.db, m.rows[0]!.id, m.roti, m.rice, 4, null, env, { now: NOW_2029 })).rejects.toThrow(/maximum/i);
  });

  it("a pair with no dish in the target category on the plan is not offered", async () => {
    const m = await seedMenu();
    await h.db.delete(s.dishes).where(eq(s.dishes.planId, m.order.planId));
    const o = (await Calendar.load(h.db, m.order.id, NOW_2029))!.order;
    expect(await d1SwapEnv(h.db).pairRule(o, m.roti, m.rice)).toBeNull();
  });
});
