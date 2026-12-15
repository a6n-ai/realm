import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { setPlans } from "../dish-categories.d1";
import { addonItemsForOrder, portionsAfterSwaps } from "../eating-day-portions.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;

describe("eating-day-portions.d1", () => {
  it("computes post-swap portions per swapped date and keeps folded count add-ons separate", async () => {
    const k = tag();
    const { order } = await seedOrder(h.db, "active");

    expect(await portionsAfterSwaps(h.db, order.id, [{ eatingDays: [{ date: "2030-01-07", appliedSwaps: [] }] }])).toEqual({});
    expect(await portionsAfterSwaps(h.db, "ord_missing", [{
      eatingDays: [{ date: "2030-01-07", appliedSwaps: [{ fromCategory: "x", toCategory: "y", qtyFrom: 1, qtyTo: 1 }] }],
    }])).toEqual({});

    const [sabzi, rice, roti] = await h.db.insert(s.dishCategories).values([
      { key: `sabzi_${k}`, label: "Sabzi", enabled: true, selectable: true, sortOrder: 1, tuUnitType: "weight", tuUnitSize: "8.00", tuUnitLabel: "oz" },
      { key: `rice_${k}`, label: "Rice", enabled: true, selectable: false, sortOrder: 2, tuUnitType: "count", tuUnitSize: "1.00", tuUnitLabel: "unit" },
      { key: `roti_${k}`, label: "Roti", enabled: true, selectable: false, sortOrder: 3, tuUnitType: "count", tuUnitSize: "4.00", tuUnitLabel: "roti" },
    ] as never).returning();
    for (const c of [sabzi!, rice!, roti!]) await setPlans(h.db, c.id, [order.planId]);

    await h.db.insert(s.mealSizeItems).values([
      { mealSizeId: order.mealSizeId, planId: order.planId, name: "Sabzi 12oz", category: sabzi!.key, tuAmount: "1.50", sortOrder: 1 },
      { mealSizeId: order.mealSizeId, planId: order.planId, name: "Rice 1", category: rice!.key, tuAmount: "1.00", sortOrder: 2 },
      { mealSizeId: order.mealSizeId, planId: order.planId, name: "Roti 4", category: roti!.key, tuAmount: "1.00", sortOrder: 3 },
    ] as never);

    // Count add-on (extra roti) should not inflate the meal's folded roti count.
    await h.db.insert(s.orderAddons).values({
      orderId: order.id,
      addonKey: `adn_${k}`,
      addonName: "Extra Roti",
      category: roti!.key,
      planId: order.planId,
      tuAmount: "0.75",
      pricePerTiffin: "2.00",
      qty: 2,
      amount: "4.00",
    } as never);

    const addons = await addonItemsForOrder(h.db, order.id);
    expect(addons).toHaveLength(2);

    const out = await portionsAfterSwaps(h.db, order.id, [
      { eatingDays: [{ date: "2030-01-07", appliedSwaps: [] }] },
      { eatingDays: [{ date: "2030-01-08", appliedSwaps: [{ fromCategory: roti!.key, toCategory: rice!.key, qtyFrom: 1, qtyTo: 1 }] }] },
    ]);

    expect(Object.keys(out)).toEqual(["2030-01-08"]);
    expect(out["2030-01-08"]).toEqual({
      [sabzi!.key]: ["12oz"],
      [rice!.key]: ["2 unit"],
      [roti!.key]: [],
    });
  });
});
