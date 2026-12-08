// @vitest-db
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { nextWeekday } from "@foundry/commons";

const who = { id: 0n, publicId: "" };
vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => ({ user: { id: who.publicId } }) }));
vi.mock("@/lib/services/session-service", async (real) => ({ ...(await real<object>()), currentUserId: async () => who.id }));

const { db } = await import("@/db/client");
const { deliveries, ledgerEntries, mealSelections, orderActivities, orders, payments, users } = await import("@/db/schema");
const { deleteNonSystemUsers } = await import("@/db/test-helpers");
const { loadCatalogSnapshot } = await import("@/lib/catalog/load");
const { createOrder } = await import("@/lib/orders/create-order");
const { loadCheckoutProps } = await import("../load-props");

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
    contact: { email: `u${Math.random().toString(36).slice(2)}@test.invalid`, fullName, phone, addressLine: `${fullName} Road`, city: "Toronto", postalCode: "M5V 2T6" },
  });
  const [o] = await db.select().from(orders).where(eq(orders.publicId, publicId));
  const [u] = await db.select().from(users).where(eq(users.id, o!.userId!));
  return u!;
}

describe("loadCheckoutProps on the wire", () => {
  beforeEach(reset);
  afterAll(reset);

  it("is the caller's own plain data, with no secret key", async () => {
    const a = await makeCustomer("+16475550321", "Customer Alpha");
    await makeCustomer("+16475550322", "Customer Bravo");
    Object.assign(who, { id: a.id, publicId: a.publicId });
    const props = (await loadCheckoutProps(null))!;
    expect(JSON.parse(JSON.stringify(props))).toEqual(props);
    const sent = JSON.stringify(props);
    expect(sent).toContain("Customer Alpha");
    for (const theirs of ["Customer Bravo", "+16475550322"]) expect(sent).not.toContain(theirs);
    expect(sent).not.toMatch(/\b(sk|rk)_(live|test)_|whsec_|secretKey|webhookSecret|passwordHash/);
  });
});
