import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { loadChatPlans } from "../plan.d1";
import { NOW, seedPlan, secondPlan } from "./fixture";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
  await h.db.insert(s.app).values({ timezone: "UTC", cutoffHour: 18 } as never);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });
beforeEach(async () => {
  for (const t of [s.payments, s.deliveries, s.orders, s.users]) await h.db.delete(t);
});

const only = async (userId: string) => (await loadChatPlans(h.db, userId, NOW))[0]!;

describe("loadChatPlans", () => {
  it("describes a running plan", async () => {
    const m = await seedPlan(h.db, [
      { date: "2030-01-04" },
      { date: "2030-01-07", cutoffAt: NOW + 3_600_000 },
      { date: "2030-01-08" },
    ]);
    expect(await only(m.userId)).toEqual({
      orderId: m.order.id, title: "Size", diet: "Plan", status: "active", left: expect.any(Number), last: "2030-01-08",
      next: { date: "2030-01-07", cutoffAt: NOW + 3_600_000 }, changes: "ok", locked: false,
    });
  });

  it("is sorted by next delivery, and another customer's plan never appears", async () => {
    const m = await seedPlan(h.db, [{ date: "2030-01-10" }]);
    const sooner = await secondPlan(h.db, m.order, [{ date: "2030-01-07" }]);
    const none = await secondPlan(h.db, m.order, [{ date: "2030-01-08", status: "paused" }]);
    await seedPlan(h.db, [{ date: "2030-01-07" }]);
    expect((await loadChatPlans(h.db, m.userId, NOW)).map((p) => p.orderId)).toEqual([sooner.id, m.order.id, none.id]);
  });

  it("next is null when every remaining day is paused", async () => {
    const m = await seedPlan(h.db, [{ date: "2030-01-07", status: "paused" }, { date: "2030-01-08", status: "paused" }]);
    expect(await only(m.userId)).toMatchObject({ next: null, last: "2030-01-08" });
  });

  it("next skips a day that carries no tiffin", async () => {
    const m = await seedPlan(h.db, [{ date: "2030-01-07", units: 0 }, { date: "2030-01-08" }]);
    expect((await only(m.userId)).next?.date).toBe("2030-01-08");
  });

  it("changes is website for a health, quantity or weekly-drop plan, and trial for a trial", async () => {
    const day = [{ date: "2030-01-07" }];
    const health = await seedPlan(h.db, day);
    await h.db.update(s.plans).set({ planType: "healthy" }).where(eq(s.plans.id, health.order.planId));
    expect((await only(health.userId)).changes).toBe("website");

    const quantity = await seedPlan(h.db, day);
    await h.db.update(s.orders).set({ ordering: "quantity", unitsPerDelivery: [5] }).where(eq(s.orders.id, quantity.order.id));
    expect((await only(quantity.userId)).changes).toBe("website");

    const weekly = await seedPlan(h.db, day);
    await h.db.update(s.deliveryFrequencies).set({ weekdays: ["mon"] }).where(eq(s.deliveryFrequencies.id, weekly.order.frequencyId));
    expect((await only(weekly.userId)).changes).toBe("website");

    const trial = await seedPlan(h.db, day);
    await h.db.update(s.orders).set({ trialLength: 2 }).where(eq(s.orders.id, trial.order.id));
    expect((await only(trial.userId)).changes).toBe("trial");
  });

  it("is locked during payment review", async () => {
    const m = await seedPlan(h.db, [{ date: "2030-01-07" }]);
    await h.db.insert(s.payments).values({ orderId: m.order.id, organizationId: m.order.organizationId, amount: "200.00", method: "etransfer", status: "pending_verification" } as never);
    expect(await only(m.userId)).toMatchObject({ locked: true, status: "payment_review" });
  });
});
