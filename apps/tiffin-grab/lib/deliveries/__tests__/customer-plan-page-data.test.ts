// @vitest-db
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { nextWeekday } from "@foundry/commons";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/tenant/resolve-request-org", () => ({ resolveRequestOrg: async () => null }));

const { db } = await import("@/db/client");
const { deliveries, ledgerEntries, mealSelections, orderActivities, orders, payments, users } = await import("@/db/schema");
const { deleteNonSystemUsers } = await import("@/db/test-helpers");
const { loadCatalogSnapshot } = await import("@/lib/catalog/load");
const { createOrder } = await import("@/lib/orders/create-order");
const { loadCustomerDeliveries } = await import("../view/customer-plan.service");

async function reset() {
  await db.delete(mealSelections);
  await db.delete(deliveries);
  await db.delete(ledgerEntries);
  await db.delete(orderActivities);
  await db.delete(payments);
  await db.delete(orders);
  await deleteNonSystemUsers();
}

async function makeOrder(phone: string, fullName: string) {
  const snap = await loadCatalogSnapshot();
  const mealSize = snap.mealSizes.find((m) => m.planId === snap.plans[0]!.id) ?? snap.mealSizes[0]!;
  const { publicId } = await createOrder({
    planKey: snap.plans[0]!.key,
    selections: { mealSizeId: mealSize.publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 1, startDate: nextWeekday(new Date()).toISOString().slice(0, 10) },
    contact: { email: `u${Math.random().toString(36).slice(2)}@test.invalid`, fullName, phone, addressLine: "1 St", city: "Toronto", postalCode: "M5V 2T6" },
  });
  const [o] = await db.select().from(orders).where(eq(orders.publicId, publicId));
  const [u] = await db.select().from(users).where(eq(users.id, o!.userId!));
  return { order: o!, userId: u!.id };
}

describe("loadCustomerDeliveries as page data", () => {
  beforeEach(reset);
  afterAll(reset);

  it("falls back to the caller's own plan for another customer's id, and names nothing of theirs", async () => {
    const a = await makeOrder("+16475550301", "Customer Alpha");
    const b = await makeOrder("+16475550302", "Customer Bravo");
    const data = await loadCustomerDeliveries(a.userId, { sub: b.order.publicId });
    if (data.kind !== "plan") throw new Error(data.kind);
    expect(data.plan.sub.publicId).toBe(a.order.publicId);
    const sent = JSON.stringify(data);
    for (const theirs of [b.order.publicId, "Customer Bravo"]) expect(sent).not.toContain(theirs);
  });

  it("is plain wire data without internal zone or meal size ids", async () => {
    const a = await makeOrder("+16475550301", "Customer Alpha");
    const data = await loadCustomerDeliveries(a.userId, {});
    if (data.kind !== "plan") throw new Error(data.kind);
    for (const sub of [data.plan.sub, ...data.subs]) expect(Object.keys(sub)).not.toEqual(expect.arrayContaining(["zoneId"]));
    for (const sub of [data.plan.sub, ...data.subs]) expect(Object.keys(sub)).not.toEqual(expect.arrayContaining(["mealSizeId"]));
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
  });
});
