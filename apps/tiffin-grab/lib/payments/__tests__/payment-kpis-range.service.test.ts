// @vitest-db
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { deliveries, ledgerEntries, orderActivities, orders, payments, stripeEvents } from "@/db/schema";
import { deleteNonSystemUsers } from "@/db/test-helpers";
import { e2ePlanStart } from "@/db/test-dates";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { createOrder } from "@/lib/orders/create-order";

vi.mock("@/lib/auth/guards", () => ({ can: async () => true }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));

const { countStripeAttention, getLedgerKpis, getLogKpis, getPaymentKpis } = await import("../payments-list.service");

async function reset() {
  for (const table of [stripeEvents, orderActivities, deliveries, ledgerEntries, payments, orders]) await db.delete(table);
  await deleteNonSystemUsers();
}

// The cards above the payments tabs get the page's whole query. A search opens the table to all dates, and a
// drill link can carry one end only: neither may reach the database as NaN.
describe("payment cards during a search or an open date range", () => {
  it.each([{ q: "anything" }, { from: "1700000000000" }, { to: "1700000000000" }])("answers for %o", async (sp) => {
    const { range } = await getPaymentKpis(sp);
    expect(Number.isFinite(range.from) && Number.isFinite(range.to)).toBe(true);
  });

  it("keeps the cards on the date range while the table searches all dates", async () => {
    expect((await getPaymentKpis({ q: "anything" } as { from?: string })).range).toEqual((await getPaymentKpis({})).range);
  });
});

// One row of each kind from 1970: a search must not pull it into cards that otherwise show this month.
describe("payment cards beside a search", () => {
  beforeAll(async () => {
    await reset();
    const size = (await loadCatalogSnapshot()).mealSizes.find((m) => !m.trial && !m.custom)!;
    await createOrder({
      planKey: size.planKey,
      selections: { mealSizeId: size.publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 4, startDate: e2ePlanStart() },
      contact: { email: "kpi-range@test.invalid", fullName: "Range", phone: "+16475550003", addressLine: "3 Test St", city: "Toronto", postalCode: "M5V 2T6" },
    });
    const [order] = await db.select({ id: orders.id, userId: orders.userId }).from(orders);
    const [old] = await db.insert(payments).values({ orderId: order!.id, amount: "1.00", method: "stripe", status: "rejected", createdAt: 1 }).returning({ id: payments.id });
    await db.insert(ledgerEntries).values({ userId: order!.userId!, orderId: order!.id, direction: "credit", type: "payment", amount: "1.00", createdAt: 1 });
    await db.insert(orderActivities).values({ orderId: order!.id, type: "payment_claimed", createdAt: 1 });
    await db.insert(stripeEvents).values({ eventId: "evt_kpi_range", paymentId: old!.id, type: "e2e.noop", payload: {}, receivedAt: 1, error: "old" });
  }, 120_000);
  afterAll(reset);

  it.each([
    ["needs attention", countStripeAttention],
    ["ledger", getLedgerKpis],
    ["provider logs", getLogKpis],
  ])("%s counts the same during a search", async (_name, cards) => {
    expect(await cards({ q: "anything" } as { from?: string })).toEqual(await cards({}));
  });
});
