import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { resolveSegment } from "../segment.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("resolveSegment on D1", () => {
  it("filters by order count, total spend in dollars and verified phone", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ total: "250.00" } as never).where(eq(s.orders.id, a.order.id));
    await h.db.update(s.orders).set({ total: "20.00" } as never).where(eq(s.orders.id, b.order.id));
    await h.db.update(s.users).set({ phoneVerified: true } as never).where(eq(s.users.id, a.user.id));

    const all = await resolveSegment(h.db, {});
    expect(all).toEqual(expect.arrayContaining([a.user.id, b.user.id]));
    expect(await resolveSegment(h.db, { minTotalSpend: 100 })).toEqual([a.user.id]);
    expect(await resolveSegment(h.db, { minOrderCount: 2 })).toEqual([]);
    expect(await resolveSegment(h.db, { requireVerifiedPhone: true })).toEqual([a.user.id]);
    expect(await resolveSegment(h.db, { lastOrderAfter: Date.now() + 60_000 })).toEqual([]);
  });
});
