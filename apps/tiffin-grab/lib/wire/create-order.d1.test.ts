import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { createOrder } from "./create-order.d1";

let h: Awaited<ReturnType<typeof openD1>>;
let k: string;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
  k = Math.random().toString(36).slice(2, 8);
  await h.db.insert(s.organization).values({ name: `Org ${k}`, clientCode: `c${k}` } as never);
  await h.db.insert(s.app).values({ timezone: "UTC", cutoffHour: 17, currency: "CAD", defaultCountry: "CA" } as never);
  const [plan] = await h.db.insert(s.plans).values({ key: `p${k}`, name: "Plan", foodCategory: "tiffin" } as never).returning();
  const [size] = await h.db.insert(s.mealSizes).values({ key: `s${k}`, name: "Size", planId: plan!.id, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00" } as never).returning();
  const [slot] = await h.db.insert(s.dishCategories).values({ key: `lunch${k}`, label: "Lunch", enabled: true } as never).returning();
  await h.db.insert(s.categoryPlans).values({ categoryId: slot!.id, planId: plan!.id } as never);
  await h.db.insert(s.mealSizeItems).values({ mealSizeId: size!.id, planId: plan!.id, name: "Roti", category: `lunch${k}`, tuAmount: "1.00" } as never);
  await h.db.insert(s.deliveryFrequencies).values({ key: "5_day", name: "Mon-Fri", daysPerWeek: 5, weekdays: ["mon", "tue", "wed", "thu", "fri"] } as never);
  await h.db.insert(s.leadSources).values([{ key: "website", label: "Website" }, { key: "manual", label: "Manual" }] as never);
  await h.db.insert(s.durationPackages).values({ weeks: 1 } as never);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

describe("createOrder facade on D1", () => {
  it("places an order with the global db and the default client, with no seams passed by the caller", async () => {
    const r = await createOrder({
      planKey: `p${k}`,
      selections: { mealSizeId: (await h.db.select().from(s.mealSizes).where(eq(s.mealSizes.key, `s${k}`)))[0]!.id, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 1, startDate: "2029-12-10" },
      contact: { fullName: "Asha Rao", phone: "+14035551234", email: `a${k}@example.com`, addressLine: "1 Main St", city: "Calgary", postalCode: "T2T 2T2" },
    } as never);
    const [o] = await h.db.select().from(s.orders).where(eq(s.orders.id, r.publicId));
    expect(o).toBeTruthy();
    expect(o!.organizationId).toBeTruthy();
    expect(["active", "waitlisted", "pending"]).toContain(o!.status);
  });
});
