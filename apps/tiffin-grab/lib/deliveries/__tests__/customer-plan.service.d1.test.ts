import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import { datesFor, seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { NOW_2029, testDeps } from "./calendar-fixture";
import { loadCustomerDeliveriesD1, type CustomerPlanOutside } from "../view/customer-plan.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const NOW = Date.UTC(2026, 11, 22, 16, 0, 0);
const outside = (orgId: string | null): CustomerPlanOutside => ({
  orders: {
    deps: testDeps(),
    app: async () => ({ timezone: "UTC", cutoffHour: 17, minTiffinsPerWeek: 1, maxTiffinsPerWeek: 7 }),
    start: { foodCategory: async () => "tiffin", startDateFor: async (_d, o) => o.startDate, assertStartable: async () => {}, scheduleDeliveries: async () => {}, flag: async () => {} },
    award: async () => {},
    now: NOW_2029,
  },
  orgId,
  stripeRuntimeUp: async () => false,
  now: NOW,
});

async function seedPlan(name: string) {
  const m = await seedOrder(h.db, "active");
  await h.db.update(s.users).set({ name }).where(eq(s.users.id, m.user.id));
  await h.db.insert(s.deliveries).values(datesFor(m.order, 5).map((d) => ({ ...d, status: "scheduled", tiffinUnits: 1 })) as never);
  return m;
}

describe("loadCustomerDeliveriesD1", () => {
  it("shows the no-plan state to a customer without a plan", async () => {
    const m = await seedOrder(h.db, "cancelled");
    const data = await loadCustomerDeliveriesD1(h.db, outside(m.org.id), m.user.id, {});
    expect(data.kind).toBe("none");
  });

  it("falls back to the caller's own plan for another customer's id, and names nothing of theirs", async () => {
    const a = await seedPlan("Customer Alpha");
    const b = await seedPlan("Customer Bravo");
    const data = await loadCustomerDeliveriesD1(h.db, outside(a.org.id), a.user.id, { sub: b.order.id });
    if (data.kind !== "plan") throw new Error(data.kind);
    expect(data.plan.sub.publicId).toBe(a.order.id);
    const sent = JSON.stringify(data);
    for (const theirs of [b.order.id, "Customer Bravo"]) expect(sent).not.toContain(theirs);
  });

  it("is plain wire data without internal zone or meal size ids", async () => {
    const a = await seedPlan("Customer Alpha");
    const data = await loadCustomerDeliveriesD1(h.db, outside(a.org.id), a.user.id, {});
    if (data.kind !== "plan") throw new Error(data.kind);
    for (const sub of [data.plan.sub, ...data.subs]) {
      expect(Object.keys(sub)).not.toEqual(expect.arrayContaining(["zoneId"]));
      expect(Object.keys(sub)).not.toEqual(expect.arrayContaining(["mealSizeId"]));
    }
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
  });
});
