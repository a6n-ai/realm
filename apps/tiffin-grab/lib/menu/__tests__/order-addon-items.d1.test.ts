import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { ADDON_SORT_BASE } from "../grid-types";
import {
  addonItemsByOrder,
  addonItemsForOrder,
  addonPickIndexes,
  buildSubscriptionAddons,
  countsWithAddons,
  countsWithoutAddons,
  loadSubscriptionAddons,
  orderAddonValues,
} from "../order-addon-items.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;

describe("order-addon-items.d1", () => {
  it("addonItemsByOrder and addonItemsForOrder expand qty, preserve order and chunk >100 ids", async () => {
    expect(await addonItemsByOrder(h.db, [])).toEqual(new Map());

    const k = tag();
    const { order: a } = await seedOrder(h.db, "active");
    const { order: b } = await seedOrder(h.db, "active");
    const [fbPlan] = await h.db.insert(s.plans).values({ key: `fb_${k}`, name: "FB" } as never).returning();

    await h.db.insert(s.orderAddons).values([
      {
        orderId: a.id,
        addonKey: `adn1_${k}`,
        addonName: "Extra Roti",
        category: `roti_${k}`,
        planId: a.planId,
        fallbackPlanIds: [fbPlan!.id],
        tuAmount: "0.50",
        pricePerTiffin: "1.50",
        qty: 2,
        amount: "30.00",
      },
      {
        orderId: a.id,
        addonKey: `adn2_${k}`,
        addonName: "Extra Sabzi",
        category: `sabzi_${k}`,
        planId: fbPlan!.id,
        fallbackPlanIds: [],
        tuAmount: "1.00",
        pricePerTiffin: "2.50",
        qty: 1,
        amount: "25.00",
      },
    ] as never);

    const manyIds = [a.id, a.id, b.id, ...Array.from({ length: 110 }, (_, i) => `ord_missing_${i}`)];
    const byOrder = await addonItemsByOrder(h.db, manyIds);
    expect(byOrder.get(b.id)).toBeUndefined();
    expect(byOrder.get(a.id)).toEqual([
      { category: `roti_${k}`, tuAmount: "0.50", sortOrder: ADDON_SORT_BASE, planId: a.planId, fallbackPlanIds: [fbPlan!.id], maxTuAmount: null, addon: true },
      { category: `roti_${k}`, tuAmount: "0.50", sortOrder: ADDON_SORT_BASE + 1, planId: a.planId, fallbackPlanIds: [fbPlan!.id], maxTuAmount: null, addon: true },
      { category: `sabzi_${k}`, tuAmount: "1.00", sortOrder: ADDON_SORT_BASE + 2, planId: fbPlan!.id, fallbackPlanIds: [], maxTuAmount: null, addon: true },
    ]);
    expect(await addonItemsForOrder(h.db, a.id)).toEqual(byOrder.get(a.id));
    expect(await addonItemsForOrder(h.db, b.id)).toEqual([]);
  });

  it("loadSubscriptionAddons formats folded count and container weight portions, and handles unknown categories", async () => {
    expect(await loadSubscriptionAddons(h.db, [])).toEqual(new Map());

    const k = tag();
    const { order } = await seedOrder(h.db, "active");
    expect(await loadSubscriptionAddons(h.db, [order.id])).toEqual(new Map());

    const [roti, sabzi] = await h.db.insert(s.dishCategories).values([
      { key: `roti_l_${k}`, label: "Roti", enabled: true, selectable: false, sortOrder: 1, tuUnitType: "count", tuUnitSize: "4.00", tuUnitLabel: "roti" },
      { key: `sabzi_l_${k}`, label: "Sabzi", enabled: true, selectable: true, sortOrder: 2, tuUnitType: "weight", tuUnitSize: "8.00", tuUnitLabel: "oz" },
    ] as never).returning();

    await h.db.insert(s.orderAddons).values([
      { orderId: order.id, addonKey: `r_${k}`, addonName: "Roti Pack", category: roti!.key, planId: order.planId, tuAmount: "0.50", pricePerTiffin: "1.00", qty: 3, amount: "3.00" },
      { orderId: order.id, addonKey: `s_${k}`, addonName: "Veg Sabzi", category: sabzi!.key, planId: order.planId, tuAmount: "1.00", pricePerTiffin: "2.00", qty: 2, amount: "4.00" },
      { orderId: order.id, addonKey: `u_${k}`, addonName: "Mystery", category: `unknown_${k}`, planId: order.planId, tuAmount: "1.00", pricePerTiffin: "1.00", qty: 1, amount: "1.00" },
    ] as never);

    const ids = [order.id, ...Array.from({ length: 105 }, (_, i) => `ord_none_${i}`)];
    const loaded = await loadSubscriptionAddons(h.db, ids);
    expect(loaded.get(order.id)).toEqual([
      { name: "Roti Pack", qty: 3, category: roti!.key, folded: true, portion: "6 roti" },
      { name: "Veg Sabzi", qty: 2, category: sabzi!.key, folded: false, portion: "8oz" },
      { name: "Mystery", qty: 1, category: `unknown_${k}`, folded: false, portion: null },
    ]);

    expect(buildSubscriptionAddons([], new Map())).toEqual(new Map());
  });

  it("orderAddonValues resolves planId, fallbackPlanIds and total amount in SQLite", async () => {
    const k = tag();
    const { order, org } = await seedOrder(h.db, "active");
    const [addonPlan, fbPlan] = await h.db.insert(s.plans).values([
      { key: `ap_${k}`, name: "Addon Plan" },
      { key: `fbp_${k}`, name: "Fallback Plan" },
    ] as never).returning();
    await h.db.insert(s.addons).values({
      key: `cat_adn_${k}`,
      name: "Special Sabzi",
      category: "sabzi",
      planId: addonPlan!.id,
      fallbackPlanIds: [fbPlan!.id],
      pricePerTiffin: "2.33",
      tuAmount: "1.00",
    } as never);

    expect(() =>
      orderAddonValues(order.id, [{ key: "bad", name: "Bad", category: "sabzi", planKey: null, tuAmount: 1, pricePerTiffin: 1, qty: 1 }], 5, org.id),
    ).toThrow(/has no plan/);

    const values = orderAddonValues(
      order.id,
      [
        { key: `cat_adn_${k}`, name: "Special Sabzi", category: "sabzi", planKey: addonPlan!.key, tuAmount: 1, pricePerTiffin: 2.33, qty: 2 },
        { key: `missing_${k}`, name: "Adhoc", category: "dal", planKey: addonPlan!.key, tuAmount: 1.5, pricePerTiffin: 1.25, qty: 1 },
      ],
      3,
      org.id,
    );
    await h.db.insert(s.orderAddons).values(values);

    const inserted = await h.db.select().from(s.orderAddons).where(eq(s.orderAddons.orderId, order.id));
    expect(inserted).toHaveLength(2);
    const first = inserted.find((r) => r.addonKey === `cat_adn_${k}`)!;
    expect(first).toMatchObject({
      planId: addonPlan!.id,
      fallbackPlanIds: [fbPlan!.id],
      tuAmount: "1.00",
      pricePerTiffin: "2.33",
      qty: 2,
      amount: "13.98",
      organizationId: org.id,
    });
    const second = inserted.find((r) => r.addonKey === `missing_${k}`)!;
    expect(second).toMatchObject({
      planId: addonPlan!.id,
      fallbackPlanIds: [],
      amount: "3.75",
    });
  });

  it("re-exports pure helpers addonPickIndexes, countsWithAddons and countsWithoutAddons", () => {
    const items = [
      { category: "sabzi", tuAmount: "1.00", sortOrder: 1 },
      { category: "sabzi", tuAmount: "1.00", sortOrder: ADDON_SORT_BASE, addon: true as const },
      { category: "dal", tuAmount: "1.00", sortOrder: 2 },
    ];
    expect(addonPickIndexes(items.slice(0, 1), [])).toEqual(new Map());
    expect(addonPickIndexes(items, [])).toEqual(new Map([["sabzi", new Set([2])]]));
    expect(addonPickIndexes(items, [{ fromCategory: "sabzi", toCategory: "dal", qtyFrom: 1, qtyTo: 1, fromRow: 0 }])).toEqual(
      new Map([["sabzi", new Set([1])]]),
    );

    const withAddons = countsWithAddons({ sabzi: 2, dal: 1 }, [{ category: "sabzi", qty: 2 }, { category: "roti", qty: 1 }]);
    expect(withAddons).toEqual({ sabzi: 4, dal: 1, roti: 1 });
    expect(countsWithoutAddons(withAddons, [{ category: "sabzi" }, { category: "roti" }])).toEqual({ sabzi: 3, dal: 1, roti: 0 });
  });
});
