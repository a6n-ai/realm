// @vitest-db
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { deliveries, ledgerEntries, orders, organization, payments, ticketMessages, tickets, users } from "@/db/schema";
import { deleteNonSystemUsers } from "@/db/test-helpers";
import { e2ePlanStart } from "@/db/test-dates";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { createOrder } from "@/lib/orders/create-order";

vi.mock("@/lib/auth/guards", () => ({ can: async () => true }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));

const { ticketsService } = await import("../tickets.service");

const EMAIL = "ticket-context@test.invalid";
let customerId: bigint;
let ownOrg: string;
let otherOrg: string;

async function reset() {
  for (const table of [ticketMessages, tickets, deliveries, ledgerEntries, payments, orders]) await db.delete(table);
  await deleteNonSystemUsers();
  if (otherOrg) await db.delete(organization).where(eq(organization.id, otherOrg));
}

// A customer of two franchises: staff of one must not read what the other holds about them.
describe("ticket page context for a customer of two franchises", () => {
  beforeAll(async () => {
    await reset();
    const size = (await loadCatalogSnapshot()).mealSizes.find((m) => !m.trial && !m.custom)!;
    await createOrder({
      planKey: size.planKey,
      selections: { mealSizeId: size.publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 4, startDate: e2ePlanStart() },
      contact: { email: EMAIL, fullName: "Two Franchises", phone: "+16475550002", addressLine: "2 Test St", city: "Toronto", postalCode: "M5V 2T6" },
    });
    const [customer] = await db.select({ id: users.id }).from(users).where(eq(users.email, EMAIL));
    customerId = customer!.id;
    const [order] = await db.select({ organizationId: orders.organizationId }).from(orders).where(eq(orders.userId, customerId));
    ownOrg = order!.organizationId!;
    const [other] = await db.insert(organization).values({ name: "Other franchise", clientCode: `TCX-${Date.now()}` }).returning({ id: organization.id });
    otherOrg = other!.id;
    await db.update(orders).set({ status: "active", organizationId: otherOrg }).where(eq(orders.userId, customerId));
    await db.insert(tickets).values([
      { raisedBy: customerId, subject: "Ours", category: "general", organizationId: ownOrg },
      { raisedBy: customerId, subject: "Theirs", category: "general", organizationId: otherOrg },
    ]);
  }, 120_000);
  afterAll(reset);

  it("lists only the chats of the franchises the viewer sees", async () => {
    expect((await ticketsService.customerChats(customerId, [ownOrg])).map((t) => t.subject)).toEqual(["Ours"]);
    expect(await ticketsService.customerChats(customerId, [])).toEqual([]);
    expect(await ticketsService.customerChats(customerId, "all")).toHaveLength(2);
  });

  it("falls back to the customer's current plan only within the franchises the viewer sees", async () => {
    const noOrder = { raisedBy: customerId, orderId: null };
    expect(await ticketsService.customerOrder(noOrder, [ownOrg])).toBeUndefined();
    expect(await ticketsService.customerOrder(noOrder, [otherOrg])).toMatchObject({ status: "active" });
  });

  it("shows the order a visible ticket is about", async () => {
    const [order] = await db.select({ id: orders.id, publicId: orders.publicId }).from(orders).where(eq(orders.userId, customerId));
    expect(await ticketsService.customerOrder({ raisedBy: customerId, orderId: order!.id }, [ownOrg])).toMatchObject({ publicId: order!.publicId });
  });
});
