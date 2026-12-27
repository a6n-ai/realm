import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";
import * as s from "@/db/d1/schema";
import { listOrderActivitiesPageD1 } from "./order-activities-list.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("order activity feed on D1", () => {
  it("lists activities newest first with a system actor and pages the total", async () => {
    const { order } = await seedRows(h.db, [{ date: "2030-11-04" }]);
    await h.db.insert(s.orderActivities).values([
      { orderId: order.id, type: "note", note: "first", createdAt: 1000 },
      { orderId: order.id, type: "note", note: "second", createdAt: 2000, source: "whatsapp" },
    ] as never);
    const page = await listOrderActivitiesPageD1(h.db, "all", true, undefined, { page: 0, size: 1 });
    expect(page.total).toBeGreaterThanOrEqual(2);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ actorKind: "system", orderPublicId: order.id, source: "whatsapp" });
    const asc = await listOrderActivitiesPageD1(h.db, "all", true, undefined, { page: 0, size: 50 }, { column: "time", dir: "asc" });
    expect((await listOrderActivitiesPageD1(h.db, [], true, undefined, { page: 0, size: 50 })).total).toBe(0);
    await h.db.insert(s.orderActivities).values({ orderId: order.id, type: "payment_verified", note: "cash", createdAt: 3000 } as never);
    const noFinance = await listOrderActivitiesPageD1(h.db, "all", false, undefined, { page: 0, size: 50 });
    expect(noFinance.items.some((r) => r.type === "payment_verified" || r.type === "note")).toBe(false);
    expect((await listOrderActivitiesPageD1(h.db, "all", true, undefined, { page: 0, size: 50 })).total).toBeGreaterThan(noFinance.total);
    expect(asc.items.map((r) => r.note).filter(Boolean).slice(0, 2)).toEqual(["first", "second"]);
  });
});
