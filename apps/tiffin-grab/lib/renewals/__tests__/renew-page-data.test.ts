// @vitest-db
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { nextWeekday } from "@foundry/commons";

const who = { id: 0n, publicId: "" };
vi.mock("@/lib/web/headers", () => ({ headers: async () => new Headers({ host: "app.tiffingrab.ca", "x-route": "/me/renew" }), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => ({ user: { id: who.publicId } }) }));
vi.mock("@/lib/services/session-service", async (real) => ({ ...(await real<object>()), currentUserId: async () => who.id }));
vi.mock("@/lib/payments/card-checkout-context", () => ({ cardCheckoutContext: async () => ({ publishableKey: null, methodLabel: "Card", savedCards: [], prefill: {}, feeNote: null }) }));

const { db } = await import("@/db/client");
const { deliveries, ledgerEntries, mealSelections, orderActivities, orders, payments, users } = await import("@/db/schema");
const { deleteNonSystemUsers } = await import("@/db/test-helpers");
const { loadCatalogSnapshot } = await import("@/lib/catalog/load");
const { createOrder } = await import("@/lib/orders/create-order");
const { renewPageData } = await import("../renew.page-data");

async function reset() {
  await db.delete(mealSelections);
  await db.delete(deliveries);
  await db.delete(ledgerEntries);
  await db.delete(orderActivities);
  await db.delete(payments);
  await db.delete(orders);
  await deleteNonSystemUsers();
}

async function makeCustomer(phone: string, fullName: string) {
  const snap = await loadCatalogSnapshot();
  const mealSize = snap.mealSizes.find((m) => m.planId === snap.plans[0]!.id && !m.trial) ?? snap.mealSizes[0]!;
  const { publicId } = await createOrder({
    planKey: snap.plans[0]!.key,
    selections: { mealSizeId: mealSize.publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 1, startDate: nextWeekday(new Date()).toISOString().slice(0, 10) },
    contact: { email: `u${Math.random().toString(36).slice(2)}@test.invalid`, fullName, phone, addressLine: "1 St", city: "Toronto", postalCode: "M5V 2T6" },
  });
  const [o] = await db.select().from(orders).where(eq(orders.publicId, publicId));
  const [u] = await db.select().from(users).where(eq(users.id, o!.userId!));
  return { order: o!, user: u! };
}

describe("renewPageData", () => {
  beforeEach(reset);
  afterAll(reset);

  async function asAlpha() {
    const a = await makeCustomer("+16475550301", "Customer Alpha");
    const b = await makeCustomer("+16475550302", "Customer Bravo");
    Object.assign(who, { id: a.user.id, publicId: a.user.publicId });
    return { a, b };
  }

  it("offers quick renew from the caller's own plan, as plain wire data", async () => {
    const { a, b } = await asAlpha();
    const data = await renewPageData(a.user.id, null, {});
    if (data.kind !== "quick") throw new Error(data.kind);
    expect(Array.isArray(data.modes)).toBe(true);
    expect(data.quick.sourceOrderPublicId).toBe(a.order.publicId);
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
    const sent = JSON.stringify(data);
    for (const theirs of [b.order.publicId, "Customer Bravo", "+16475550302"]) expect(sent).not.toContain(theirs);
  });

  it("opens the stepper for ?full=1, keeping the promo code of the link", async () => {
    const { a } = await asAlpha();
    const data = await renewPageData(a.user.id, null, { full: "1", c: "save10" });
    if (data.kind !== "wizard") throw new Error(data.kind);
    expect(data.wizard.initialPlanType).toBe("tiffin");
    expect(Array.isArray(data.wizard.modes)).toBe(true);
    expect(data.wizard.origin).toBe("subscribe");
    expect(data.wizard.promoCodes).toEqual(["SAVE10"]);
    expect(data.wizard.quote).toBeNull();
    expect(data.wizard.currentPlan?.startDate).toBeTruthy();
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
  });
});
