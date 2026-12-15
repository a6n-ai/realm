import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { setPlans } from "../dish-categories.d1";
import { saveMyMealSelections } from "../meal-actions.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;
const addDays = (iso: string, d: number) => new Date(Date.parse(iso) + d * 86_400_000).toISOString().slice(0, 10);
let weeks = 0;
const nextMonday = () => addDays("2036-05-05", 7 * (weeks += 1));

describe("meal-actions.d1", () => {
  it("saves picks for the owner, refuses unauthenticated / other users / payment-locked customers, and lets staff bypass lock", async () => {
    const k = tag();
    const weekStart = nextMonday();
    const { order, org, user } = await seedOrder(h.db, "active");
    const [sabzi] = await h.db.insert(s.dishCategories).values({ key: `sabzi_${k}`, label: "Sabzi", enabled: true, selectable: true, sortOrder: 0 } as never).returning();
    await setPlans(h.db, sabzi!.id, [order.planId]);
    await h.db.insert(s.mealSizeItems).values({ mealSizeId: order.mealSizeId, planId: order.planId, name: "Sabzi", category: sabzi!.key, sortOrder: 0 } as never);
    await h.db.update(s.orders).set({ categoryCounts: { [sabzi!.key]: 1 } } as never).where(eq(s.orders.id, order.id));
    const [d1, d2] = await h.db.insert(s.dishes).values([
      { name: `Palak ${k}`, planId: order.planId, category: sabzi!.key },
      { name: `Chana ${k}`, planId: order.planId, category: sabzi!.key },
    ] as never).returning();
    const [week] = await h.db.insert(s.menuWeeks).values({ weekStart, foodCategory: "tiffin", status: "released", orderCutoff: 1 } as never).returning();
    await h.db.insert(s.menuItems).values([
      { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: sabzi!.id, dishId: d1!.id, isDefault: true, position: 0 },
      { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: sabzi!.id, dishId: d2!.id, isDefault: false, position: 1 },
    ] as never);
    const now = Date.parse(`${weekStart}T12:00:00Z`);
    await h.db.insert(s.deliveries).values({ orderId: order.id, organizationId: org.id, deliveryDate: weekStart, status: "scheduled", cutoffAt: now + 60_000, tiffinUnits: 1 } as never);

    expect(await saveMyMealSelections(h.db, { userId: null, staff: null }, { orderId: order.id, picks: [] }, now)).toEqual({ saved: 0 });

    const pick = { menuWeekId: week!.id, dayOfWeek: "mon" as const, slot: sabzi!.key, personIndex: 1, dishId: d1!.id };
    await expect(saveMyMealSelections(h.db, { userId: null, staff: null }, { orderId: order.id, picks: [pick] }, now)).rejects.toThrow(/Not signed in/);
    await expect(saveMyMealSelections(h.db, { userId: "usr_other", staff: null }, { orderId: order.id, picks: [pick] }, now)).rejects.toThrow(/Subscription not found/);

    // Payment review locks customer edits, while staff with visible scope can still save.
    const [pay] = await h.db.insert(s.payments).values({ orderId: order.id, status: "pending_verification", method: "etransfer", amount: "200.00", organizationId: org.id } as never).returning();
    await expect(saveMyMealSelections(h.db, { userId: user.id, staff: null }, { orderId: order.id, picks: [pick] }, now)).rejects.toThrow(/confirm your payment/);

    expect(await saveMyMealSelections(h.db, { userId: "usr_staff", staff: { visible: [org.id], defaultOrgId: org.id, canWrite: true } }, { orderId: order.id, picks: [pick] }, now)).toEqual({ saved: 1 });

    // Once payment is paid, customer can update their pick.
    await h.db.update(s.payments).set({ status: "paid" }).where(eq(s.payments.id, pay!.id));
    expect(await saveMyMealSelections(h.db, { userId: user.id, staff: null }, { orderId: order.id, picks: [{ ...pick, dishId: d2!.id }] }, now)).toEqual({ saved: 1 });

    const rows = await h.db.select().from(s.mealSelections).where(eq(s.mealSelections.orderId, order.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.dishId).toBe(d2!.id);
  });
});
