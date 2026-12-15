import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { getAnalyticsFilterOptions } from "../shared-filters.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("shared-filters.d1", () => {
  it("scopes mealSizes, zones, orgs and tickets to visible organizations", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");

    const [zA] = await h.db.insert(s.deliveryZones).values({ name: "ZoneSF_A", postalPrefixes: ["M5V"], active: true, organizationId: a.org.id } as never).returning();
    const [zB] = await h.db.insert(s.deliveryZones).values({ name: "ZoneSF_B", postalPrefixes: ["M4W"], active: true, organizationId: b.org.id } as never).returning();
    await h.db.update(s.orders).set({ zoneId: zA!.id }).where(eq(s.orders.id, a.order.id));
    await h.db.update(s.orders).set({ zoneId: zB!.id }).where(eq(s.orders.id, b.order.id));

    await h.db.insert(s.tickets).values([
      { raisedBy: a.user.id, subject: "Cold", category: "food_meal", subcategory: "food_quality", orderId: a.order.id, organizationId: a.org.id },
      { raisedBy: b.user.id, subject: "Late", category: "delivery", subcategory: "late_delivery", orderId: b.order.id, organizationId: b.org.id },
    ] as never);

    const [sizeA] = await h.db.select().from(s.mealSizes).where(eq(s.mealSizes.id, a.order.mealSizeId));
    const [sizeB] = await h.db.select().from(s.mealSizes).where(eq(s.mealSizes.id, b.order.mealSizeId));

    const resA = await getAnalyticsFilterOptions(h.db, [a.org.id]);
    expect(resA.orgs.map((o) => o.value)).toEqual([a.org.id]);
    expect(resA.zones.map((z) => z.value)).toEqual(["ZoneSF_A"]);
    expect(resA.mealSizes.map((m) => m.value)).toEqual([sizeA!.key]);
    expect(resA.mealSizes.map((m) => m.value)).not.toContain(sizeB!.key);
    expect(resA.tickets).toEqual([{ category: "food_meal", subcategory: "food_quality" }]);

    const empty = await getAnalyticsFilterOptions(h.db, []);
    expect(empty.orgs).toEqual([]);
    expect(empty.zones).toEqual([]);
    expect(empty.mealSizes).toEqual([]);
    expect(empty.tickets).toEqual([]);
  });
});
