import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { seedHoliday, seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";
import { assertStartable, earliestNewPlanStart } from "../order-window.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

async function plan() {
  const seeded = await seedRows(h.db, [{ date: "2026-12-21" }, { date: "2027-01-15" }]);
  const [p] = await h.db.select().from(s.plans).where(eq(s.plans.id, seeded.order.planId));
  return { ...seeded, cat: p!.foodCategory, base: { userId: seeded.order.userId, foodCategory: p!.foodCategory, organizationId: seeded.order.organizationId, durationWeeks: 2 } };
}

describe("assertStartable on D1", () => {
  it("refuses a window inside a running plan and names the first free day; the day after its last tiffin is fine", async () => {
    const { base, order } = await plan();
    await expect(assertStartable(h.db, { ...base, startDate: "2027-01-05" })).rejects.toThrow("through 2027-01-15 — choose a start date on or after 2027-01-16");
    await expect(assertStartable(h.db, { ...base, startDate: "2026-12-10" })).rejects.toThrow(/already have a plan running/);
    await assertStartable(h.db, { ...base, startDate: "2027-01-16" });
    await assertStartable(h.db, { ...base, startDate: "2027-01-05", excludeOrderId: order.id });
    expect(await earliestNewPlanStart(h.db, order.userId!, base.foodCategory)).toBe("2027-01-16");
  });

  it("only the rows still holding a day count: a cancelled or moved-away tail frees the band", async () => {
    const { base, order, rows: [, tail] } = await plan();
    await h.db.update(s.deliveries).set({ status: "cancelled" }).where(eq(s.deliveries.id, tail!.id));
    await assertStartable(h.db, { ...base, startDate: "2026-12-23", durationWeeks: 1 });
    await expect(assertStartable(h.db, { ...base, startDate: "2026-12-20", durationWeeks: 1 })).rejects.toThrow(/choose a start date on or after 2026-12-22/);
    expect(await earliestNewPlanStart(h.db, order.userId!, base.foodCategory)).toBe("2026-12-22");
  });

  it("ended orders and other customers or categories do not block; no rows falls back to start plus weeks", async () => {
    const { base, order } = await plan();
    const other = await plan();
    await assertStartable(h.db, { ...base, userId: other.order.userId, startDate: "2026-12-22", excludeOrderId: other.order.id });
    await assertStartable(h.db, { ...base, foodCategory: "no-such-category", startDate: "2027-01-05" });
    await h.db.update(s.orders).set({ status: "cancelled" }).where(eq(s.orders.id, order.id));
    await assertStartable(h.db, { ...base, startDate: "2027-01-05" });
    await h.db.update(s.orders).set({ status: "active" }).where(eq(s.orders.id, order.id));
    await h.db.delete(s.deliveries).where(eq(s.deliveries.orderId, order.id));
    expect(await earliestNewPlanStart(h.db, order.userId!, base.foodCategory)).toBe("2027-01-18");
  });

  it("refuses a closed start day unless holiday checks are off; a guest (no user) skips the overlap check", async () => {
    const { base, order } = await plan();
    await seedHoliday(h.db, order.organizationId!, "2027-02-01", "Family Day");
    await expect(assertStartable(h.db, { ...base, startDate: "2027-02-01" })).rejects.toThrow(/We are closed on .* \(Family Day\)/);
    await assertStartable(h.db, { ...base, startDate: "2027-02-01", holiday: false });
    await assertStartable(h.db, { ...base, userId: null, startDate: "2027-01-05" });
    await assertStartable(h.db, { ...base, organizationId: null, startDate: "2027-02-01" });
  });
});
