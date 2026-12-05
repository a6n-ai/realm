// @vitest-db
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { nextWeekday } from "@foundry/commons";

const ALL = ["order:read", "order:write", "order:manage", "finance:read"];
const grants = new Set<string>();
const without = (...missing: string[]) => {
  grants.clear();
  for (const g of ALL) if (!missing.includes(g)) grants.add(g);
};
vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/auth/guards", () => ({ can: async (p: Record<string, string[]>) => Object.entries(p).every(([r, actions]) => actions.every((a) => grants.has(`${r}:${a}`))) }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));
vi.mock("@/lib/auth/visible-orgs", () => ({ resolveSessionVisibleOrgIds: async () => "all" }));
vi.mock("@/lib/staff/reassign", () => ({ canReassign: async () => false }));
vi.mock("@foundry/places", async (orig) => ({ ...(await orig<object>()), resolveAndPersist: async () => null }));
const claimContext = vi.fn();
vi.mock("@/lib/payments/verification", async (orig) => {
  const real = await orig<typeof import("@/lib/payments/verification")>();
  claimContext.mockImplementation(real.getClaimPaymentContext);
  return { ...real, getClaimPaymentContext: claimContext };
});

const { db } = await import("@/db/client");
const { deliveries, ledgerEntries, orderActivities, orders, payments, users } = await import("@/db/schema");
const { loadCatalogSnapshot } = await import("@/lib/catalog/load");
const { createOrder } = await import("../create-order");
const { orderDetailData } = await import("../order-detail.page-data");

const created: (typeof orders.$inferSelect)[] = [];

async function makeOrder(snap: Awaited<ReturnType<typeof loadCatalogSnapshot>>, tag: string) {
  const { publicId } = await createOrder({
    planKey: snap.plans[0].key,
    selections: {
      mealSizeId: snap.mealSizes[0].publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"],
      includeSaturday: false, includeSunday: false, durationWeeks: 1,
      startDate: nextWeekday(new Date()).toISOString().slice(0, 10),
    },
    contact: { email: `detail-${tag}${Math.random().toString(36).slice(2)}@test.invalid`, fullName: `Detail ${tag}`, phone: `+1647557${String(Math.floor(Math.random() * 10000)).padStart(4, "0")}`, addressLine: "1 St", city: "Toronto", postalCode: "M5V 2T6" },
  });
  const [row] = await db.select().from(orders).where(eq(orders.publicId, publicId));
  created.push(row!);
  await db.delete(ledgerEntries).where(eq(ledgerEntries.orderId, row!.id));
  await db.delete(payments).where(eq(payments.orderId, row!.id));
  await db.update(orders).set({ status: "active" }).where(eq(orders.id, row!.id));
  return row!;
}

describe("order detail page data", () => {
  let owing: typeof orders.$inferSelect;
  let settled: typeof orders.$inferSelect;
  beforeAll(async () => {
    const snap = await loadCatalogSnapshot();
    owing = await makeOrder(snap, "owing");
    settled = await makeOrder(snap, "settled");
    await db.insert(payments).values([
      { orderId: owing.id, amount: "4321.77", status: "pending_verification", reference: "REF-SECRET" },
      { orderId: owing.id, amount: "1234.88", status: "refunded" },
      { orderId: owing.id, amount: "777.55", status: "awaiting_payment" },
    ]);
    await db.insert(orderActivities).values({ orderId: owing.id, type: "payment_claimed", note: "claimed with REF-ACTIVITY" });
  });
  afterAll(async () => {
    if (created.length === 0) return;
    const ids = created.map((o) => o.id);
    const userIds = created.map((o) => o.userId).filter((id): id is bigint => id != null);
    await db.delete(deliveries).where(inArray(deliveries.orderId, ids));
    await db.delete(orderActivities).where(inArray(orderActivities.orderId, ids));
    await db.delete(ledgerEntries).where(inArray(ledgerEntries.orderId, ids));
    await db.delete(payments).where(inArray(payments.orderId, ids));
    await db.delete(orders).where(inArray(orders.id, ids));
    if (userIds.length) await db.delete(users).where(inArray(users.id, userIds));
  });
  beforeEach(() => {
    claimContext.mockClear();
    without();
  });

  it("answers null for an unknown order", async () => {
    expect(await orderDetailData("ord_nope", {})).toBeNull();
  });

  it("sends a viewer with every permission the payments, their banner and the payment activity", async () => {
    const { page } = (await orderDetailData(owing.publicId, {}))!;
    // A bigint (any internal id) would make this throw.
    const text = JSON.stringify(page);
    for (const shown of ["4321.77", "1234.88", "777.55", "REF-SECRET", "REF-ACTIVITY"]) expect(text).toContain(shown);
    expect(page.pendingPay).toMatchObject({ amount: "4321.77", reference: "REF-SECRET" });
    expect(page.toReview).toBe(1);
    expect(page.stages.money).toMatchObject({ refunded: 1234.88 });
    expect(page.deliveries.data.week).not.toBeNull();
    expect(claimContext).toHaveBeenCalled();
  });

  it("without finance:read sends no payment, owed amount or payment activity, and looks up no claim", async () => {
    without("finance:read");
    const { page } = (await orderDetailData(owing.publicId, {}))!;
    const text = JSON.stringify(page);
    for (const secret of ["4321.77", "1234.88", "777.55", "REF-SECRET", "REF-ACTIVITY", "payment_claimed", "stripeCustomerId"]) expect(text).not.toContain(secret);
    expect(page).toMatchObject({ payments: null, pendingPay: null, toReview: 0, unpaidRenewal: null, stages: { money: null } });
    expect(claimContext).not.toHaveBeenCalled();
  });

  it("offers a complimentary tiffin and delivery status changes only with order:manage", async () => {
    const allowed = (await orderDetailData(settled.publicId, {}))!.page;
    expect(allowed.complimentary).not.toBeNull();
    expect(allowed.deliveries.data.canEditDeliveryStatus).toBe(true);
    without("order:manage");
    const refused = (await orderDetailData(settled.publicId, {}))!.page;
    expect(refused.complimentary).toBeNull();
    expect(refused.deliveries.data.canEditDeliveryStatus).toBe(false);
  });
});
