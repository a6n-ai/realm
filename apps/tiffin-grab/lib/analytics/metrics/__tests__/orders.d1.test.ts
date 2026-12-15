import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { buildAnalyticsScope } from "../scope.d1";
import { countCustomers, countOrders } from "../orders.d1";

const TZ = "America/Toronto";
let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("orders.d1", () => {
  it("counts orders and distinct customers within date, facet, status and org scope", async () => {
    const inRangeAt = Date.parse("2026-03-10T16:00:00Z");
    const outRangeAt = Date.parse("2026-02-10T16:00:00Z");

    const a1 = await seedOrder(h.db, "active");
    const a2 = await seedOrder(h.db, "cancelled");
    const aOld = await seedOrder(h.db, "active");
    const other = await seedOrder(h.db, "active");

    await h.db.update(s.orders).set({ createdAt: inRangeAt }).where(eq(s.orders.id, a1.order.id));
    await h.db.update(s.orders).set({ organizationId: a1.org.id, userId: a1.user.id, createdAt: inRangeAt }).where(eq(s.orders.id, a2.order.id));
    await h.db.update(s.orders).set({ organizationId: a1.org.id, createdAt: outRangeAt }).where(eq(s.orders.id, aOld.order.id));
    await h.db.update(s.orders).set({ createdAt: inRangeAt }).where(eq(s.orders.id, other.order.id));

    const scope = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31" }, [a1.org.id], TZ);
    expect(await countOrders(h.db, scope)).toBe(2);
    expect(await countCustomers(h.db, scope)).toBe(1);
    expect(await countOrders(h.db, scope, { status: ["cancelled"] })).toBe(1);

    const empty = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31" }, [], TZ);
    expect(await countOrders(h.db, empty)).toBe(0);
    expect(await countCustomers(h.db, empty)).toBe(0);
  });
});
