import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { deleteLedgerEntry, recordLedgerEntry, totalSavings, totalSpent } from "../ledger.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("ledger.service.d1", () => {
  it("records entries with actor createdBy, converts cents to dollars, and computes totalSpent / totalSavings", async () => {
    const a = await seedOrder(h.db, "active");
    const [actor] = await h.db
      .insert(s.users)
      .values({ email: `staff_${Date.now()}@example.com`, role: "admin", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never)
      .returning();

    expect(await totalSpent(h.db, a.user.id, "all")).toBe("0.00");
    expect(await totalSavings(h.db, a.user.id, "all")).toBe("0.00");

    await recordLedgerEntry(h.db, { userId: a.user.id, orderId: a.order.id, direction: "credit", type: "payment", amount: 125.5, organizationId: a.org.id }, actor!.id);
    await recordLedgerEntry(h.db, { userId: a.user.id, orderId: a.order.id, direction: "debit", type: "refund", amount: "25.25", organizationId: a.org.id });
    await recordLedgerEntry(h.db, { userId: a.user.id, orderId: a.order.id, direction: "debit", type: "discount", amount: 10.75, memo: "Coupon SAVE10" });
    await recordLedgerEntry(h.db, { userId: a.user.id, orderId: a.order.id, direction: "debit", type: "discount", amount: "4.25", memo: "coin redemption" });

    const rows = await h.db.select().from(s.ledgerEntries).where(eq(s.ledgerEntries.userId, a.user.id));
    expect(rows).toHaveLength(4);
    expect(rows[0]!.createdBy).toBe(actor!.id);

    expect(await totalSpent(h.db, a.user.id, "all")).toBe("100.25");
    expect(await totalSavings(h.db, a.user.id, "all")).toBe("15.00");
  });

  it("scopes totalSpent and totalSavings by visible organizations through orders.organization_id and fails closed on empty", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    // Give user from `a` an order in org `b` as well, plus an unlinked adjustment row.
    const [orderB] = await h.db
      .insert(s.orders)
      .values({
        userId: a.user.id,
        organizationId: b.org.id,
        planId: b.order.planId,
        mealSizeId: b.order.mealSizeId,
        frequencyId: b.order.frequencyId,
        status: "active",
        durationWeeks: 2,
        startDate: "2026-12-21",
        tiffinCount: 10,
        perTiffinPrice: "10.00",
        pricingSnapshot: {},
        total: "100.00",
        deploymentId: `D-cross-${Date.now()}`,
        fullName: "Test",
        addressLine: "1 Main",
        city: "Calgary",
        postalCode: "T2T2T2",
      } as never)
      .returning();

    await recordLedgerEntry(h.db, { userId: a.user.id, orderId: a.order.id, direction: "credit", type: "payment", amount: 80, organizationId: b.org.id }); // ledger.organizationId lies; orders.organizationId is `a.org.id`
    await recordLedgerEntry(h.db, { userId: a.user.id, orderId: a.order.id, direction: "debit", type: "discount", amount: 5 });
    await recordLedgerEntry(h.db, { userId: a.user.id, orderId: orderB!.id, direction: "credit", type: "payment", amount: 300, organizationId: a.org.id }); // order is in `b.org.id`
    await recordLedgerEntry(h.db, { userId: a.user.id, orderId: orderB!.id, direction: "debit", type: "discount", amount: 40 });
    await recordLedgerEntry(h.db, { userId: a.user.id, direction: "credit", type: "payment", amount: 50, memo: "unlinked" });

    expect(await totalSpent(h.db, a.user.id, [a.org.id])).toBe("80.00");
    expect(await totalSavings(h.db, a.user.id, [a.org.id])).toBe("5.00");
    expect(await totalSpent(h.db, a.user.id, [b.org.id])).toBe("300.00");
    expect(await totalSavings(h.db, a.user.id, [b.org.id])).toBe("40.00");
    expect(await totalSpent(h.db, a.user.id, "all")).toBe("430.00");
    expect(await totalSavings(h.db, a.user.id, "all")).toBe("45.00");

    // Empty visible scope fails closed
    expect(await totalSpent(h.db, a.user.id, [])).toBe("0.00");
    expect(await totalSavings(h.db, a.user.id, [])).toBe("0.00");
  });

  it("refuses deletes because ledger_entries is append-only", () => {
    expect(() => deleteLedgerEntry()).toThrow("ledger_entries is append-only");
  });
});
