import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/db/d1/schema";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { markPaymentCaptured } from "../capture.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h?.close(); });

describe("capture.d1", () => {
  it("captures once across concurrent calls, credits ledger including surcharge, and stamps actor on activity", async () => {
    const { order, org, user } = await seedOrder(h.db, "pending");
    const [actor] = await h.db
      .insert(s.users)
      .values({ email: `staff_cap_${Date.now()}@example.com`, role: "admin", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never)
      .returning();
    const [pay] = await h.db
      .insert(s.payments)
      .values({ orderId: order.id, organizationId: org.id, method: "etransfer", status: "pending_verification", amount: "100.00", surchargeAmount: "2.50" } as never)
      .returning();

    const results = await Promise.all([
      markPaymentCaptured(h.db, pay!.id, { actorId: actor!.id }),
      markPaymentCaptured(h.db, { id: pay!.id }, { actorId: actor!.id }),
    ]);
    expect(results.filter((r) => r.won)).toHaveLength(1);
    expect(results.every((r) => r.orderId === order.id)).toBe(true);

    const ledgerRows = await h.db.select().from(s.ledgerEntries).where(eq(s.ledgerEntries.paymentId, pay!.id));
    expect(ledgerRows).toHaveLength(1);
    expect(ledgerRows[0]).toMatchObject({ userId: user.id, direction: "credit", type: "payment", amount: "102.50" });

    const acts = await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, order.id));
    expect(acts).toHaveLength(1);
    expect(acts[0]).toMatchObject({ type: "payment_verified", createdBy: actor!.id, note: "etransfer · 100.00" });
  });

  it("refuses manual capture of stripe payments without fromProvider", async () => {
    const { order, org } = await seedOrder(h.db, "pending");
    const [pay] = await h.db
      .insert(s.payments)
      .values({ orderId: order.id, organizationId: org.id, method: "stripe", status: "awaiting_payment", amount: "50.00" } as never)
      .returning();
    await expect(markPaymentCaptured(h.db, pay!.id)).rejects.toThrow("Card payments settle automatically");
  });
});
