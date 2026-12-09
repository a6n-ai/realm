import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, asc, eq } from "drizzle-orm";
import { addDaysIso } from "@foundry/commons/util/dates";

const session = { user: null as { id: string; role: string } | null };
vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => (session.user ? session : null) }));
vi.mock("@/lib/auth/guards", async (orig) => ({ ...(await orig<typeof import("@/lib/auth/guards")>()), can: async () => true }));
vi.mock("@/lib/web/cache", async (orig) => ({ ...(await orig<typeof import("@/lib/web/cache")>()), revalidatePath: () => {}, revalidateTag: () => {} }));

const { db } = await import("@/db/client");
const { deliveries, deliveryDishPicks, dishes, menuWeeks, orders, users } = await import("@/db/schema");
const { ordersService, readOrder } = await import("../orders.service");
const { quoteOrderAddons } = await import("../order-addons.service");
const { applyDeliverySwap, removeDeliverySwap } = await import("@/lib/menu/category-swaps.service");
const { selectionsService } = await import("@/lib/menu/selections.service");
const { loadPickGrid } = await import("@/lib/menu/pick-grid-actions");
const { makeQuantityOrder, releaseHealthWeek, resetQuantity, seedHealth, startSunday } = await import("../../menu/__tests__/quantity-fixtures");

const S = startSunday();

async function setup() {
  const health = await seedHealth();
  const weekId = await releaseHealthWeek(S, health.dishIds);
  const made = await makeQuantityOrder({ split: [3, 4], weekdays: ["wed", "sun"] });
  const [order] = await db.update(orders).set({ status: "active" }).where(eq(orders.id, made.id)).returning();
  const [first] = await db.select().from(deliveries).where(eq(deliveries.orderId, order!.id)).orderBy(asc(deliveries.deliveryDate));
  const [dish] = await db.select().from(dishes).where(eq(dishes.id, health.dishIds[0]!));
  const fresh = async () => (await db.select().from(orders).where(eq(orders.id, order!.id)))[0]!;
  return { order: order!, first: first!, dish: dish!, weekId, health, fresh };
}

describe("day-only edits on a meal plan", () => {
  beforeEach(async () => {
    await resetQuantity();
    session.user = null;
  });
  afterAll(resetQuantity);

  it("refuses changing eating days", async () => {
    const { order } = await setup();
    await expect(ordersService.changeEatingDays(order.publicId, ["mon"])).rejects.toThrow("A meal plan has no eating days to change");
  });

  it.each([{ durationWeeks: 2 }, { frequencyId: 1n }])("refuses patching %o even before any delivery exists", async (patch) => {
    const { order } = await setup();
    await db.delete(deliveries).where(eq(deliveries.orderId, order.id));
    await expect(ordersService.update(order.publicId, patch)).rejects.toThrow("A meal plan's duration and delivery days can't be edited");
  });

  it("refuses add-ons", async () => {
    const { order } = await setup();
    await expect(quoteOrderAddons(order.publicId, [{ key: "roti", qty: 1 }], "simulated")).rejects.toThrow("A meal plan can't take add-ons");
  });

  it("refuses swaps", async () => {
    const { first } = await setup();
    await expect(applyDeliverySwap(first.publicId, "sabzi", "dal", 1, null)).rejects.toThrow("A meal plan has no swaps");
    await expect(removeDeliverySwap(first.publicId, "dcs_missing", null)).rejects.toThrow("A meal plan has no swaps");
  });

  it("refuses a day-style dish selection", async () => {
    const { order, dish, weekId } = await setup();
    const [menuWeek] = await db.select().from(menuWeeks).where(eq(menuWeeks.id, weekId));
    await expect(selectionsService.setSelection({ order, menuWeek: menuWeek!, dayOfWeek: "sun", slot: "meals", personIndex: 1, dishPublicId: dish.publicId }))
      .rejects.toThrow("A meal plan's dishes are chosen by quantity");
  });

  it("has no pick grid", async () => {
    const { order } = await setup();
    const [owner] = await db.select().from(users).where(eq(users.id, order.userId!));
    session.user = { id: owner!.publicId, role: "user" };
    expect(await loadPickGrid(order.publicId, [S])).toEqual({ ok: true, grid: null });
  });

  it("reports the ordering and the split", async () => {
    const { order } = await setup();
    expect(await readOrder(order.publicId, "all")).toMatchObject({ ordering: "quantity", unitsPerDelivery: [3, 4] });
  });

  it("blocks a start change once a meal was chosen, and a staff reset clears it", async () => {
    const { order, first, health, fresh } = await setup();
    expect(await ordersService.startChangeBlocker(order.id, "active")).toBeNull();
    await db.insert(deliveryDishPicks).values({ deliveryId: first.id, dishId: health.dishIds[0]!, quantity: 0, autoQuantity: 3 });
    expect(await ordersService.startChangeBlocker(order.id, "active")).toBeNull();
    await db.update(deliveryDishPicks).set({ quantity: 1 }).where(eq(deliveryDishPicks.deliveryId, first.id));
    await expect(ordersService.changeStartDate(order.publicId, addDaysIso(S, 7))).rejects.toThrow("already changed");
    await ordersService.changeStartDate(order.publicId, addDaysIso(S, 7), { reset: true });
    expect((await fresh()).startDate).toBe(addDaysIso(S, 7));
    expect(await db.select().from(deliveryDishPicks)).toEqual([]);
  });

  it("blocks a start change while checkout choices are held, and a staff reset drops them", async () => {
    const { order, dish, fresh } = await setup();
    await db.update(orders).set({ draftDishPicks: [{ delivery: 0, dishId: dish.publicId, quantity: 1 }] }).where(eq(orders.id, order.id));
    expect(await ordersService.startChangeBlocker(order.id, "active")).toBe("The customer has already changed this plan's deliveries or dishes");
    await ordersService.changeStartDate(order.publicId, addDaysIso(S, 7), { reset: true });
    expect((await fresh()).draftDishPicks).toBeNull();
    expect(await db.select().from(deliveryDishPicks)).toEqual([]);
  });
});
