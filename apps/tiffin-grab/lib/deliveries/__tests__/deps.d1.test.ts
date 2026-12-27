import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { Calendar } from "../calendar/calendar";
import { d1CalendarDeps } from "../calendar/deps.d1";
import { orderTiffinCounts } from "../customer-deliveries.service.d1";
import { seedRows } from "./calendar-fixture";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const orderOf = async (id: string) => (await Calendar.load(h.db, id, Date.UTC(2029, 11, 1)))!.order;

describe("d1CalendarDeps", () => {
  it("reads frequency, settings, payments and pause limits from the tables", async () => {
    const { order } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await h.db.update(s.deliveryFrequencies).set({ weekdays: ["mon", "wed"] } as never).where(eq(s.deliveryFrequencies.id, order.frequencyId));
    const pay = (status: string, over: object = {}, at = 0) => ({ orderId: order.id, organizationId: order.organizationId, method: "stripe", status, amount: "50.00", createdAt: at, ...over });
    await h.db.insert(s.payments).values([pay("awaiting_payment", {}, 1), pay("paid", {}, 2), pay("rejected", { addonRequest: { x: 1 } }, 3)] as never);
    const deps = d1CalendarDeps(h.db);
    const o = await orderOf(order.id);
    expect(await deps.freq(o)).toMatchObject({ daysPerWeek: 5, weekdays: ["mon", "wed"] });
    expect(await deps.isWeekly(o)).toBe(false);
    expect(await deps.settings(o)).toMatchObject({ weekly: null, cutoffChanges: [] });
    expect(await deps.paymentStatuses(o)).toEqual(["paid", "awaiting_payment"]);
    expect(await deps.pauseLimits(o)).toEqual({ maxPauses: null, maxPauseDaysTotal: null, maxPauseStretchDays: null });
    expect(await deps.moveEnv(o).then((m) => m.maxWeeksPerDelivery)).toBeNull();
    expect(await deps.moveEnv(o).then((m) => m.listedDishes("2030-01-07"))).toBeNull();
    expect(await deps.mealSize(o)).toEqual({ allowedDays: null, servesWeekends: false });
  });

  it("caps a by-quantity order at its category's own weeks per delivery, else 2", async () => {
    const { order } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await h.db.update(s.orders).set({ ordering: "quantity", unitsPerDelivery: [4] } as never).where(eq(s.orders.id, order.id));
    await h.db.insert(s.foodCategories).values({ key: "wraps", name: "Wraps", template: "tiffin", mealStyle: "wraps" } as never);
    await h.db.update(s.plans).set({ foodCategory: "wraps" }).where(eq(s.plans.id, order.planId));
    const caps = async () => [(await d1CalendarDeps(h.db).moveEnv(await orderOf(order.id))).maxWeeksPerDelivery, (await orderTiffinCounts(h.db, order.id)).quantity?.maxWeeks];
    expect(await caps()).toEqual([2, 2]);
    await h.db.update(s.foodCategories).set({ maxWeeksPerDelivery: 4 }).where(eq(s.foodCategories.key, "wraps"));
    expect(await caps()).toEqual([4, 4]);
  });

  it("sees the same customer's other live plan of the same category on its trip and eating days", async () => {
    const a = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const b = await seedRows(h.db, [{ date: "2030-01-08", covers: ["2030-01-08", "2030-01-09"], units: 2 }]);
    await h.db.update(s.orders).set({ userId: a.order.userId, planId: a.order.planId }).where(eq(s.orders.id, b.order.id));
    const other = await d1CalendarDeps(h.db).otherPlans(await orderOf(a.order.id));
    expect(other.onTrip("2030-01-08")).toBe(b.order.startDate);
    expect(other.onTrip("2030-01-07")).toBeNull();
    expect(other.onEat("2030-01-09")).toBe(true);
    expect(other.onEat("2030-01-07")).toBe(false);
  });
});
