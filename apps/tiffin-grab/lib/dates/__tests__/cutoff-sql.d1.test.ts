import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, asc, eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { cutoffOpenSql, cutoffPassedSql } from "../cutoff-sql.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("cutoff-sql.d1", () => {
  it("treats cutoffAt <= now as passed and cutoffAt > now as open", async () => {
    const { order, org } = await seedOrder(h.db, "active");
    const now = Date.UTC(2031, 4, 15, 18, 0, 0);

    const [past, exact, open] = await h.db.insert(s.deliveries).values([
      { orderId: order.id, organizationId: org.id, deliveryDate: "2031-05-15", cutoffAt: now - 1 },
      { orderId: order.id, organizationId: org.id, deliveryDate: "2031-05-16", cutoffAt: now },
      { orderId: order.id, organizationId: org.id, deliveryDate: "2031-05-17", cutoffAt: now + 1 },
    ] as never).returning();

    const passed = await h.db
      .select({ id: s.deliveries.id })
      .from(s.deliveries)
      .where(and(eq(s.deliveries.orderId, order.id), cutoffPassedSql(now)))
      .orderBy(asc(s.deliveries.deliveryDate));
    expect(passed.map((r) => r.id)).toEqual([past!.id, exact!.id]);

    const openRows = await h.db
      .select({ id: s.deliveries.id })
      .from(s.deliveries)
      .where(and(eq(s.deliveries.orderId, order.id), cutoffOpenSql(now)))
      .orderBy(asc(s.deliveries.deliveryDate));
    expect(openRows.map((r) => r.id)).toEqual([open!.id]);
  });
});
