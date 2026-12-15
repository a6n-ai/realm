import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { setPlans } from "../dish-categories.d1";
import { loadPickGrid } from "../pick-grid-actions.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;
const addDays = (iso: string, d: number) => new Date(Date.parse(iso) + d * 86_400_000).toISOString().slice(0, 10);
let weeks = 0;
const nextMonday = () => addDays("2034-04-03", 7 * (weeks += 1));

describe("pick-grid-actions.d1", () => {
  it("loads grid with portions, swaps, provisional preview, repairs stale counts, and enforces caller access", async () => {
    const k = tag();
    const weekStart = nextMonday();
    const { order, org, user } = await seedOrder(h.db, "active");
    const [sabzi, daal] = await h.db.insert(s.dishCategories).values([
      { key: `sabzi_${k}`, label: "Sabzi", enabled: true, selectable: true, sortOrder: 0, tuUnitType: "weight", tuUnitSize: "8.00", tuUnitLabel: "oz" },
      { key: `daal_${k}`, label: "Daal", enabled: true, selectable: true, sortOrder: 1, tuUnitType: "weight", tuUnitSize: "8.00", tuUnitLabel: "oz" },
    ] as never).returning();
    await setPlans(h.db, sabzi!.id, [order.planId]);
    await setPlans(h.db, daal!.id, [order.planId]);
    await h.db.insert(s.categorySwapPairs).values({ fromCategoryId: sabzi!.id, toCategoryId: daal!.id, planId: order.planId, naturalFallback: true, receivesMissing: true } as never);
    await h.db.insert(s.mealSizeItems).values([
      { mealSizeId: order.mealSizeId, planId: order.planId, name: "Sabzi 1", category: sabzi!.key, role: "main", tuAmount: "1.50", sortOrder: 0 },
      { mealSizeId: order.mealSizeId, planId: order.planId, name: "Daal 1", category: daal!.key, role: "main", tuAmount: "1.00", sortOrder: 1 },
    ] as never);
    // Intentionally stale categoryCounts to verify repair on loadPickGrid.
    await h.db.update(s.orders).set({ startDate: weekStart, categoryCounts: { [sabzi!.key]: 99 } } as never).where(eq(s.orders.id, order.id));

    const [dSabzi, dDaal] = await h.db.insert(s.dishes).values([
      { name: `Gobi ${k}`, planId: order.planId, category: sabzi!.key },
      { name: `Moong ${k}`, planId: order.planId, category: daal!.key },
    ] as never).returning();
    const [week] = await h.db.insert(s.menuWeeks).values({ weekStart, foodCategory: "tiffin", status: "released", orderCutoff: 1 } as never).returning();
    await h.db.insert(s.menuItems).values([
      { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: sabzi!.id, dishId: dSabzi!.id, isDefault: true, position: 0 },
      { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: daal!.id, dishId: dDaal!.id, isDefault: true, position: 0 },
    ] as never);
    const now = Date.parse(`${weekStart}T12:00:00Z`);
    await h.db.insert(s.deliveries).values({
      orderId: order.id,
      organizationId: org.id,
      deliveryDate: weekStart,
      status: "scheduled",
      cutoffAt: now + 60_000,
      tiffinUnits: 1,
    } as never);

    // Empty visible scope and wrong customer both fail closed.
    expect(await loadPickGrid(h.db, { userId: null, staff: { visible: [], defaultOrgId: org.id, canWrite: true } }, order.id, [weekStart], { now })).toEqual({ error: "Subscription not found" });
    expect(await loadPickGrid(h.db, { userId: "usr_other", staff: null }, order.id, [weekStart], { now })).toEqual({ error: "Subscription not found" });

    // Owner succeeds and repairs stale categoryCounts; provisional swap updates preview cells + portions.
    const res = await loadPickGrid(
      h.db,
      { userId: user.id, staff: null },
      order.id,
      [weekStart],
      {
        now,
        provisionalSwaps: [{ forDate: weekStart, fromCategory: sabzi!.key, toCategory: daal!.key, qtyFrom: 1, qtyTo: 1 }],
      },
    );
    expect("ok" in res && res.ok).toBe(true);
    if (!("ok" in res) || !res.grid) throw new Error("expected grid");
    expect(res.grid.weekByDate).toEqual({ [weekStart]: week!.id });
    expect(res.grid.portionsBySlot).toEqual({ [sabzi!.key]: ["12oz"], [daal!.key]: ["8oz"] });
    expect(res.grid.portionsByDate[weekStart]).toEqual({ [sabzi!.key]: [], [daal!.key]: ["8oz", "12oz"] });
    expect(res.grid.cells.filter((c) => c.slot === daal!.key)).toHaveLength(2);
    expect(res.grid.cells.filter((c) => c.slot === sabzi!.key)).toHaveLength(0);

    const [repaired] = await h.db.select({ categoryCounts: s.orders.categoryCounts }).from(s.orders).where(eq(s.orders.id, order.id));
    expect(repaired!.categoryCounts).toEqual({ [sabzi!.key]: 1, [daal!.key]: 1 });
  });
});
