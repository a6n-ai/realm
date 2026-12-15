import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { markAllRead, markRead, newActivity } from "../section-seen.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("section-seen.service.d1", () => {
  it("tracks unread activity per visible org and fails closed on empty scope", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const [staff] = await h.db.insert(s.users).values({ email: `st-${a.org.id}@example.com`, role: "admin", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning();
    const now = Date.now();
    await h.db.insert(s.tickets).values({ raisedBy: a.user.id, subject: "Help", category: "general", organizationId: a.org.id, createdAt: now + 100 } as never);
    await h.db.insert(s.payments).values({ orderId: b.order.id, status: "pending_verification", method: "etransfer", amount: "10.00", claimedAt: now + 100 } as never);

    expect(await newActivity(h.db, staff!.id, [])).toEqual({ tickets: false, inquiries: false, customers: false, payments: false });
    const visA = await newActivity(h.db, staff!.id, [a.org.id]);
    expect(visA.tickets).toBe(true);
    expect(visA.payments).toBe(false);

    await markRead(h.db, staff!.id, "tickets", now + 200);
    expect((await newActivity(h.db, staff!.id, [a.org.id])).tickets).toBe(false);

    await markAllRead(h.db, staff!.id, now + 500);
    expect(await newActivity(h.db, staff!.id, "all")).toEqual({ tickets: false, inquiries: false, customers: false, payments: false });
  });
});
