import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { desc, eq } from "drizzle-orm";
import { nextWeekday } from "@foundry/commons";

const session: { user: { id: string; role: string } | null; session?: { activeOrganizationId: string } } = { user: null };
vi.mock("@/lib/auth/session", () => ({ getSession: async () => (session.user ? session : null) }));
// Staff access to a customer's order is an org permission (order:read); org roles are covered in lib/auth tests.
// Resources this staff caller is refused, so a test can tell which permission an action asks for.
const denied = new Set<string>();
vi.mock("@/lib/auth/guards", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/guards")>()),
  can: async () => true,
  requirePermission: async (perms: Record<string, string[]>) => {
    if (Object.keys(perms).some((k) => denied.has(k))) throw new (await import("@foundry/commons")).ForbiddenError("Forbidden");
  },
}));
vi.mock("@/lib/web/cache", () => ({ revalidatePath: () => undefined }));
// Saving an address geocodes it; tests must not call AWS.
vi.mock("@foundry/places", async (orig) => ({ ...(await orig<object>()), resolveAndPersist: async () => null }));

const { db } = await import("@/db/client");
const { deleteNonSystemUsers } = await import("@/db/test-helpers");
const { customerAddresses, deliveries, ledgerEntries, member, orderActivities, orders, payments, subscriptionPauses, users } = await import("@/db/schema");
const { pauseDays } = await import("@/lib/deliveries/pause-days.service");
const { addressService } = await import("@/lib/services/addresses.service");
const { getDefaultOrgId } = await import("@/lib/services/organizations.service");
const { loadCatalogSnapshot } = await import("@/lib/catalog/load");
const { createOrder } = await import("@/lib/orders/create-order");
const {
  setMyDeliveryAddress,
  loadMyPauseDays,
  pauseMyDays,
  releaseMyDays,
  rescheduleMyDelivery,
  saveDeliveryMeals,
} = await import("../customer-actions");
const { deliveryDishPicks, dishes } = await import("@/db/schema");
const { makeQuantityOrder, releaseHealthWeek, resetQuantity, seedHealth, startSunday } = await import("../../menu/__tests__/quantity-fixtures");

const PHONE_A = "+16475550401";
const PHONE_B = "+16475550402";

async function reset() {
  await db.delete(subscriptionPauses);
  await db.delete(deliveries);
  await db.delete(ledgerEntries);
  await db.delete(orderActivities);
  await db.delete(payments);
  await db.delete(orders);
  await deleteNonSystemUsers();
}

// M5V is a seeded Toronto zone -> lands "active" with materialized rows.
async function makeOrder(phone: string, fullName: string) {
  const snap = await loadCatalogSnapshot();
  const { publicId } = await createOrder({
    planKey: snap.plans[0].key,
    selections: {
      mealSizeId: snap.mealSizes[0].publicId,
      frequencyKey: "5_day",
      persons: 1,
      mealSlots: ["lunch"],
      includeSaturday: false,
      includeSunday: false,
      durationWeeks: 1,
      startDate: nextWeekday(new Date(Date.now() + 2 * 864e5)).toISOString().slice(0, 10),
    },
    contact: { email: `u${Math.random().toString(36).slice(2)}@test.invalid`,  fullName, phone, addressLine: "1 St", city: "Toronto", postalCode: "M5V 2T6" },
  });
  const [o] = await db.select().from(orders).where(eq(orders.publicId, publicId));
  return o;
}

async function firstDeliveryOf(order: { id: bigint }) {
  const [row] = await db.select().from(deliveries).where(eq(deliveries.orderId, order.id));
  return row;
}

/** Signs in as an admin of the default client, where createOrder puts every order. */
async function actAsStaff(admin: { id: bigint; publicId: string }) {
  const organizationId = (await getDefaultOrgId())!;
  await db.insert(member).values({ organizationId, userId: admin.id, role: "admin" }).onConflictDoNothing();
  session.user = { id: admin.publicId, role: "admin" };
  session.session = { activeOrganizationId: organizationId };
}

function actAs(publicId: string) {
  session.user = { id: publicId, role: "user" };
}

const ADDR = { fullName: "New Name", addressLine: "2 Ave", city: "Toronto", postalCode: "M5V 2T6" };

describe("(customer)/me/deliveries actions (integration)", () => {
  beforeEach(async () => {
    await reset();
    session.user = null;
  });
  afterAll(reset);

  it("rejects moving another user's delivery with a NotFoundError message, no state change", async () => {
    const aOrder = await makeOrder(PHONE_A, "User A");
    const bOrder = await makeOrder(PHONE_B, "User B");
    const [userA] = await db.select({ id: users.id, publicId: users.publicId }).from(orders)
      .innerJoin(users, eq(orders.userId, users.id)).where(eq(orders.id, aOrder.id));
    const bDelivery = await firstDeliveryOf(bOrder);

    actAs(userA.publicId);
    // Returned, not thrown: errors thrown across a Server Action boundary are redacted in production
    // (see lib/actions/action-result.ts).
    await expect(rescheduleMyDelivery(bDelivery.publicId, "2030-01-07")).resolves.toMatchObject({ error: expect.any(String) });
    const [row] = await db.select().from(deliveries).where(eq(deliveries.id, bDelivery.id));
    expect(row.status).toBe("scheduled");
  });

  it("rejects re-addressing another user's delivery", async () => {
    const aOrder = await makeOrder(PHONE_A, "User A");
    const bOrder = await makeOrder(PHONE_B, "User B");
    const [userA] = await db.select({ id: users.id, publicId: users.publicId }).from(orders)
      .innerJoin(users, eq(orders.userId, users.id)).where(eq(orders.id, aOrder.id));
    const bDelivery = await firstDeliveryOf(bOrder);

    actAs(userA.publicId);
    await expect(setMyDeliveryAddress(bDelivery.publicId, { newAddress: ADDR })).resolves.toMatchObject({ error: expect.any(String) });
    const [row] = await db.select().from(deliveries).where(eq(deliveries.id, bDelivery.id));
    expect(row.fullName).not.toBe(ADDR.fullName);
  });

  // A real day on B's plan with a far-off cutoff: the ownership check is the only thing that can refuse it.
  async function realDay(order: { id: bigint }) {
    const rows = await db.select().from(deliveries).where(eq(deliveries.orderId, order.id)).orderBy(desc(deliveries.deliveryDate));
    const row = rows[0]!;
    await db.update(deliveries).set({ cutoffAt: Date.now() + 1e9 }).where(eq(deliveries.id, row.id));
    return row;
  }
  const ownerOf = async (order: { id: bigint }) => (await db.select({ id: users.id, publicId: users.publicId }).from(orders)
    .innerJoin(users, eq(orders.userId, users.id)).where(eq(orders.id, order.id)))[0]!;
  const statusOf = async (id: bigint) => (await db.select().from(deliveries).where(eq(deliveries.id, id)))[0]!.status;

  it("rejects pausing a real day on another user's subscription, no state change", async () => {
    const aOrder = await makeOrder(PHONE_A, "User A");
    const bOrder = await makeOrder(PHONE_B, "User B");
    const day = await realDay(bOrder);

    actAs((await ownerOf(aOrder)).publicId);
    await expect(pauseMyDays(bOrder.publicId, [day.deliveryDate])).resolves.toMatchObject({ error: expect.any(String) });
    expect(await statusOf(day.id)).toBe("scheduled");
    expect(await db.select().from(subscriptionPauses).where(eq(subscriptionPauses.orderId, bOrder.id))).toHaveLength(0);

    actAs((await ownerOf(bOrder)).publicId);
    await expect(pauseMyDays(bOrder.publicId, [day.deliveryDate])).resolves.toMatchObject({ ok: true, paused: [day.deliveryDate], skipped: [] });
    expect(await statusOf(day.id)).toBe("paused");
  });

  it("rejects resuming, and listing, a day the other user really paused", async () => {
    const aOrder = await makeOrder(PHONE_A, "User A");
    const bOrder = await makeOrder(PHONE_B, "User B");
    const day = await realDay(bOrder);
    await pauseDays(bOrder.publicId, [day.deliveryDate], null);

    actAs((await ownerOf(aOrder)).publicId);
    await expect(releaseMyDays(bOrder.publicId, [day.deliveryDate])).resolves.toMatchObject({ error: expect.any(String) });
    await expect(releaseMyDays(bOrder.publicId, "all")).resolves.toMatchObject({ error: expect.any(String) });
    await expect(loadMyPauseDays(bOrder.publicId)).resolves.toMatchObject({ error: expect.any(String) });
    expect(await statusOf(day.id)).toBe("paused");

    actAs((await ownerOf(bOrder)).publicId);
    await expect(loadMyPauseDays(bOrder.publicId)).resolves.toMatchObject({ days: expect.arrayContaining([{ date: day.deliveryDate, paused: true }]) });
    await expect(releaseMyDays(bOrder.publicId, [day.deliveryDate])).resolves.toMatchObject({ ok: true, dates: [day.deliveryDate] });
    expect(await statusOf(day.id)).toBe("scheduled");
  });

  it("staff can pause and resume a customer's days, and the activity names the staff member", async () => {
    const bOrder = await makeOrder(PHONE_B, "User B");
    const day = await realDay(bOrder);
    const [admin] = await db.insert(users).values({ email: `admin${Math.random().toString(36).slice(2)}@test.invalid`, phone: "+16475550499", role: "admin" }).returning();

    await actAsStaff(admin);
    await expect(pauseMyDays(bOrder.publicId, [day.deliveryDate])).resolves.not.toHaveProperty("error");
    expect(await statusOf(day.id)).toBe("paused");
    await expect(releaseMyDays(bOrder.publicId, "all")).resolves.not.toHaveProperty("error");
    expect(await statusOf(day.id)).toBe("scheduled");
    const acts = await db.select().from(orderActivities).where(eq(orderActivities.orderId, bOrder.id));
    expect(acts.filter((a) => a.type === "paused" || a.type === "resumed").map((a) => a.createdBy)).toEqual([admin.id, admin.id]);
  });

  it("surfaces the cutoff gate when moving a past delivery", async () => {
    const aOrder = await makeOrder(PHONE_A, "User A");
    const [userA] = await db.select({ id: users.id, publicId: users.publicId }).from(orders)
      .innerJoin(users, eq(orders.userId, users.id)).where(eq(orders.id, aOrder.id));
    const aPastDelivery = await firstDeliveryOf(aOrder);
    await db.update(deliveries).set({ cutoffAt: Date.now() - 1000 }).where(eq(deliveries.id, aPastDelivery.id));

    actAs(userA.publicId);
    await expect(rescheduleMyDelivery(aPastDelivery.publicId, "2030-01-07")).resolves.toMatchObject({ error: expect.any(String) });
  });

  it("owner moves one delivery to a saved address; nothing is charged", async () => {
    const aOrder = await makeOrder(PHONE_A, "User A");
    const [userA] = await db.select({ id: users.id, publicId: users.publicId }).from(orders)
      .innerJoin(users, eq(orders.userId, users.id)).where(eq(orders.id, aOrder.id));
    const work = await addressService.create({ userId: userA.id, orgId: null }, { label: "Work", addressLine: "200 Bay St", city: "Toronto", postalCode: "M5J 2J1" });
    const d = await firstDeliveryOf(aOrder);

    actAs(userA.publicId);
    await expect(setMyDeliveryAddress(d.publicId, { addressPublicId: work.publicId })).resolves.toEqual({ ok: true });
    const [row] = await db.select().from(deliveries).where(eq(deliveries.id, d.id));
    expect(row.addressId).toBe(work.id);
    expect(row.addressLine).toBe("200 Bay St");
    const [after] = await db.select().from(orders).where(eq(orders.id, aOrder.id));
    expect(after.total).toBe(aOrder.total);
  });

  it("owner enters a new address for one delivery; it is saved to their book", async () => {
    const aOrder = await makeOrder(PHONE_A, "User A");
    const [userA] = await db.select({ id: users.id, publicId: users.publicId }).from(orders)
      .innerJoin(users, eq(orders.userId, users.id)).where(eq(orders.id, aOrder.id));
    const d = await firstDeliveryOf(aOrder);

    actAs(userA.publicId);
    await setMyDeliveryAddress(d.publicId, { newAddress: { addressLine: "5 Queen St", city: "Toronto", postalCode: "M5V 2T6" } });
    const book = await db.select().from(customerAddresses).where(eq(customerAddresses.userId, userA.id));
    const added = book.find((a) => a.addressLine === "5 Queen St");
    expect(added).toBeDefined();
    const [row] = await db.select().from(deliveries).where(eq(deliveries.id, d.id));
    expect(row.addressId).toBe(added!.id);
  });

  it("refuses to re-address a delivery past its cutoff", async () => {
    const aOrder = await makeOrder(PHONE_A, "User A");
    const [userA] = await db.select({ id: users.id, publicId: users.publicId }).from(orders)
      .innerJoin(users, eq(orders.userId, users.id)).where(eq(orders.id, aOrder.id));
    const d = await firstDeliveryOf(aOrder);
    await db.update(deliveries).set({ cutoffAt: Date.now() - 60_000 }).where(eq(deliveries.id, d.id));

    actAs(userA.publicId);
    await expect(setMyDeliveryAddress(d.publicId, { newAddress: { addressLine: "5 Queen St", city: "Toronto", postalCode: "M5V 2T6" } }))
      .resolves.toMatchObject({ error: expect.stringMatching(/cutoff/i) });
    const [row] = await db.select().from(deliveries).where(eq(deliveries.id, d.id));
    expect(row.addressLine).toBeNull();
  });
});

describe("saveDeliveryMeals", () => {
  beforeEach(async () => {
    await resetQuantity();
    session.user = null;
    denied.clear();
  });
  afterAll(resetQuantity);

  async function setup() {
    const health = await seedHealth();
    await releaseHealthWeek(startSunday(), health.dishIds);
    const order = await makeQuantityOrder({ split: [7], weekdays: ["sun"] });
    const delivery = await firstDeliveryOf(order);
    const [owner] = await db.select().from(users).where(eq(users.id, order.userId!));
    const [dish] = await db.select().from(dishes).where(eq(dishes.id, health.dishIds[0]!));
    const [other] = await db.insert(users).values({ email: `o${Math.random().toString(36).slice(2)}@test.invalid`, phone: "+16475550498", role: "user" }).returning();
    const [admin] = await db.insert(users).values({ email: `a${Math.random().toString(36).slice(2)}@test.invalid`, phone: "+16475550497", role: "admin" }).returning();
    const save = () => saveDeliveryMeals(delivery!.publicId, [{ dishPublicId: dish!.publicId, quantity: 7 }]);
    const saved = () => db.select().from(deliveryDishPicks).where(eq(deliveryDishPicks.deliveryId, delivery!.id));
    return { order, delivery: delivery!, owner: owner!, other: other!, admin: admin!, save, saved };
  }

  it("lets the owner choose before the cutoff", async () => {
    const { owner, save, saved } = await setup();
    actAs(owner.publicId);
    await expect(save()).resolves.toMatchObject({ ok: true });
    expect((await saved()).map((r) => r.quantity)).toEqual([7]);
  });

  it("refuses another customer and writes nothing", async () => {
    const { other, save, saved } = await setup();
    actAs(other.publicId);
    await expect(save()).resolves.toMatchObject({ error: "Delivery not found" });
    expect(await saved()).toEqual([]);
  });

  it.each([
    ["a string", "x"],
    ["a null entry", [null]],
    ["a numeric dish id", [{ dishPublicId: 5, quantity: 1 }]],
    ["a string count", [{ dishPublicId: "p", quantity: "2" }]],
    ["101 entries", Array.from({ length: 101 }, (_, i) => ({ dishPublicId: `p${i}`, quantity: 0 }))],
  ])("refuses %s with a validation message and writes nothing", async (_, picks) => {
    const { owner, delivery, saved } = await setup();
    actAs(owner.publicId);
    await expect(saveDeliveryMeals(delivery.publicId, picks as never)).resolves.toMatchObject({ error: "Send a list of dishes and meal counts" });
    expect(await saved()).toEqual([]);
  });

  it("refuses the customer while payment is unconfirmed, and lets staff through", async () => {
    const { order, owner, admin, save, saved } = await setup();
    await db.insert(payments).values({ orderId: order.id, amount: "105.00", method: "simulated", status: "pending_verification" });
    actAs(owner.publicId);
    await expect(save()).resolves.toMatchObject({ error: expect.stringContaining("confirm your payment") });
    expect(await saved()).toEqual([]);
    await actAsStaff(admin);
    await expect(save()).resolves.toMatchObject({ ok: true });
  });

  it("asks staff for subscription write before the cutoff and order write after it", async () => {
    const { delivery, admin, save } = await setup();
    await actAsStaff(admin);
    denied.add("subscription");
    await expect(save()).resolves.toMatchObject({ error: expect.stringContaining("permission") });
    await db.update(deliveries).set({ cutoffAt: Date.now() - 1000 }).where(eq(deliveries.id, delivery.id));
    await expect(save()).resolves.toMatchObject({ ok: true });
    denied.add("order");
    await expect(save()).resolves.toMatchObject({ error: expect.stringContaining("permission") });
  });

  it("refuses the customer past the cutoff", async () => {
    const { delivery, owner, save } = await setup();
    await db.update(deliveries).set({ cutoffAt: Date.now() - 1000 }).where(eq(deliveries.id, delivery.id));
    actAs(owner.publicId);
    await expect(save()).resolves.toMatchObject({ error: expect.stringContaining("cutoff") });
  });
});
