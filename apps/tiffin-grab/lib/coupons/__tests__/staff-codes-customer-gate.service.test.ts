// @vitest-db
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { couponRedemptions, coupons, deliveries, ledgerEntries, orders, payments, users } from "@/db/schema";
import { deleteNonSystemUsers } from "@/db/test-helpers";
import { e2ePlanStart } from "@/db/test-dates";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { createOrder } from "@/lib/orders/create-order";

vi.mock("@/lib/auth/guards", () => ({ can: async () => true }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));

const { listStaffCodes } = await import("../staff-codes.service");

const CODE = "RC-CUSTGATE";
const EMAIL = "code-user@test.invalid";

async function reset() {
  await db.delete(couponRedemptions);
  await db.delete(coupons).where(eq(coupons.code, CODE));
  for (const table of [deliveries, ledgerEntries, payments, orders]) await db.delete(table);
  await deleteNonSystemUsers();
}

const list = (canCustomer: boolean, q: string) =>
  listStaffCodes({ now: Date.now(), dates: {}, sort: { column: "created", dir: "desc" }, size: 10, offset: 0, q, canCustomer });

// A staff code names the customer who used it. A role with discount:read but not customer:read must not get that.
describe("staff codes and the customer who used them", () => {
  beforeAll(async () => {
    await reset();
    const size = (await loadCatalogSnapshot()).mealSizes.find((m) => !m.trial && !m.custom)!;
    await createOrder({
      planKey: size.planKey,
      selections: { mealSizeId: size.publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 4, startDate: e2ePlanStart() },
      contact: { email: EMAIL, fullName: "Code Customer", phone: "+16475550004", addressLine: "4 Test St", city: "Toronto", postalCode: "M5V 2T6" },
    });
    const [order] = await db.select({ id: orders.id, userId: orders.userId }).from(orders);
    const [issuer] = await db.insert(users).values({ email: "code-issuer@test.invalid", name: "Issuer" }).returning({ id: users.id });
    const [coupon] = await db.insert(coupons).values({ code: CODE, kind: "rep_code", name: "Staff code", valueAmount: "5.00", ownerUserId: issuer!.id }).returning({ id: coupons.id });
    await db.insert(couponRedemptions).values({ couponId: coupon!.id, userId: order!.userId!, orderId: order!.id, amountApplied: "5.00" });
  }, 120_000);
  afterAll(reset);

  it("names the customer for a viewer with customer:read", async () => {
    const { rows } = await list(true, CODE);
    expect(rows[0]).toMatchObject({ customerName: "Code Customer", customerEmail: EMAIL });
    expect((await list(true, EMAIL)).total).toBe(1);
  });

  it("neither returns nor searches the customer without it", async () => {
    const { rows } = await list(false, CODE);
    expect(rows[0]).toMatchObject({ code: CODE, customerName: null, customerEmail: null });
    expect((await list(false, EMAIL)).total).toBe(0);
    expect((await list(false, "Code Customer")).total).toBe(0);
  });
});
