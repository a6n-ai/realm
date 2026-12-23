import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { carryingTrips } from "../trip-lookup.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("trip-lookup.d1", () => {
  it("maps scheduled unmerged trips across carried eating dates and excludes paused/merged/other orders", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");

    const [wed, paused, merged, other] = await h.db
      .insert(s.deliveries)
      .values([
        { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2032-01-07", status: "scheduled", cutoffAt: 1000, coversDates: ["2032-01-05", "2032-01-06", "2032-01-07"] },
        { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2032-01-08", status: "paused", cutoffAt: 2000 },
        { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2032-01-09", status: "scheduled", cutoffAt: 3000, mergedIntoDeliveryId: "dlv_target" },
        { orderId: b.order.id, organizationId: b.org.id, deliveryDate: "2032-01-05", status: "scheduled", cutoffAt: 4000 },
      ] as never)
      .returning();

    const map = await carryingTrips(h.db, a.order.id, "2032-01-05", "2032-01-09");
    expect([...map.keys()].sort()).toEqual(["2032-01-05", "2032-01-06", "2032-01-07"]);
    expect(map.get("2032-01-05")!.id).toBe(wed!.id);
    expect(map.get("2032-01-06")!.cutoffAt).toBe(1000);
    expect(map.get("2032-01-08")).toBeUndefined();
    expect(map.get("2032-01-09")).toBeUndefined();
    void paused;
    void merged;
    void other;
  });
});
