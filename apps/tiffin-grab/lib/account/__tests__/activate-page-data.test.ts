// @vitest-db
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { nextWeekday } from "@foundry/commons";

const who = { id: 0n as bigint | null };
const staff = { read: false, visible: [] as string[] };
vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/services/session-service", async (real) => ({ ...(await real<object>()), currentUserId: async () => who.id }));
vi.mock("@/lib/auth/guards", async (real) => ({ ...(await real<object>()), can: async () => staff.read }));
vi.mock("@/lib/auth/visible-orgs", async (real) => ({ ...(await real<object>()), resolveSessionVisibleOrgIds: async () => staff.visible }));

const { db } = await import("@/db/client");
const { deliveries, ledgerEntries, mealSelections, orderActivities, orders, payments, users } = await import("@/db/schema");
const { deleteNonSystemUsers } = await import("@/db/test-helpers");
const { loadCatalogSnapshot } = await import("@/lib/catalog/load");
const { createOrder } = await import("@/lib/orders/create-order");
const { activatePageData } = await import("../activate.page-data");

async function reset() {
  await db.delete(mealSelections);
  await db.delete(deliveries);
  await db.delete(ledgerEntries);
  await db.delete(orderActivities);
  await db.delete(payments);
  await db.delete(orders);
  await deleteNonSystemUsers();
}

async function unpaidOrder() {
  const snap = await loadCatalogSnapshot();
  const mealSize = snap.mealSizes.find((m) => m.planId === snap.plans[0]!.id && !m.trial) ?? snap.mealSizes[0]!;
  const { publicId } = await createOrder({
    planKey: snap.plans[0]!.key,
    selections: { mealSizeId: mealSize.publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 1, startDate: nextWeekday(new Date()).toISOString().slice(0, 10) },
    contact: { email: `u${Math.random().toString(36).slice(2)}@test.invalid`, fullName: "Customer Alpha", phone: "+16475550311", addressLine: "1 St", city: "Toronto", postalCode: "M5V 2T6" },
  });
  const [order] = await db.select().from(orders).where(eq(orders.publicId, publicId));
  await db.update(payments).set({ status: "awaiting_payment", method: "etransfer" }).where(eq(payments.orderId, order!.id));
  await db.update(orders).set({ status: "pending" }).where(eq(orders.id, order!.id));
  const [user] = await db.select().from(users).where(eq(users.id, order!.userId!));
  return { order: order!, user: user! };
}

const customer = { user: { id: "usr_viewer", role: "user" } };
const admin = { user: { id: "usr_admin", role: "admin" } };

describe("activatePageData", () => {
  beforeEach(async () => {
    await reset();
    Object.assign(staff, { read: false, visible: [] });
  });
  afterAll(reset);

  it("reads another customer's order as missing, and an unknown id the same way", async () => {
    const { order } = await unpaidOrder();
    who.id = order.userId! + 999_999n;
    expect(await activatePageData(order.deploymentId, customer)).toBeNull();
    expect(await activatePageData("TG-NOSUCH", customer)).toBeNull();
  });

  it("gives the owner the payment claim, as wire data without internal ids", async () => {
    const { order } = await unpaidOrder();
    who.id = order.userId;
    const data = (await activatePageData(order.deploymentId, customer))!;
    expect(data.state).toBe("pay");
    expect(data.payment?.kind).toBe("claim");
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
    expect(JSON.stringify(data)).not.toContain("userId");
  });

  it("gives staff in scope the page without any payment detail, and staff outside it nothing", async () => {
    const { order } = await unpaidOrder();
    who.id = order.userId! + 999_999n;
    await db.update(orders).set({ organizationId: null }).where(eq(orders.id, order.id));
    Object.assign(staff, { read: true, visible: ["org_other"] });
    expect(await activatePageData(order.deploymentId, admin)).toBeNull();
    Object.assign(staff, { visible: "all" });
    const data = (await activatePageData(order.deploymentId, admin))!;
    expect(data.payment).toEqual({ kind: "sign-in" });
    expect(JSON.stringify(data)).not.toContain("paymentPublicId");
  });
});
