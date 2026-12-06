import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asc, eq, inArray } from "drizzle-orm";
import { nextWeekday, NotFoundError } from "@foundry/commons";
import { addDaysIso } from "@foundry/commons/util/dates";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { db } = await import("@/db/client");
const { deliveries, deliveryDishPicks, dishes, ledgerEntries, mealSelections, menuItems, menuWeeks, orderActivities, orders, payments, users } = await import("@/db/schema");
const { attachDishToPlans, categoryIdFor, testPlanId, deleteNonSystemUsers } = await import("@/db/test-helpers");
const { loadCatalogSnapshot } = await import("@/lib/catalog/load");
const { createOrder } = await import("../../orders/create-order");
const { ordersService } = await import("../../orders/orders.service");
const { assertOwnsDelivery, assertOwnsOrder } = await import("../../orders/access");
const {
  myActiveSubscriptions,
  myCalendar,
  myDeliveries,
  myPausePanel,
  mySubscriptionWindows,
  myAgendaDots,
  orderTiffinCounts,
} = await import("../customer-deliveries.service");
const { listDeliveries, rescheduleDelivery } = await import("../deliveries.service");
const { makeQuantityOrder, releaseHealthWeek, resetQuantity, seedHealth, startSunday } = await import("../../menu/__tests__/quantity-fixtures");

// Wide enough to bracket any real nextWeekday()-derived delivery date, regardless of "today".
const FROM = "2000-01-01";
const UNTIL = "2100-12-31";

const TEST_DISH_NAMES = ["Paneer Sabzi", "Aloo Sabzi", "Jeera Rice", "Bhindi Sabzi"];

async function reset() {
  await db.delete(mealSelections);
  await db.delete(menuItems);
  await db.delete(deliveries);
  await db.delete(ledgerEntries);
  await db.delete(orderActivities);
  await db.delete(payments);
  await db.delete(orders);
  await db.delete(menuWeeks);
  await db.delete(dishes).where(inArray(dishes.name, TEST_DISH_NAMES));
  await deleteNonSystemUsers();
}

// M5V is a seeded Toronto zone -> lands "active" with materialized rows.
// startOffsetWeeks staggers non-overlapping delivery windows for a customer
// that needs several live subscriptions at once (7*n days keeps the same weekday).
async function makeOrder(phone: string, fullName: string, startOffsetWeeks = 0) {
  const snap = await loadCatalogSnapshot();
  const startDate = nextWeekday(new Date());
  startDate.setUTCDate(startDate.getUTCDate() + startOffsetWeeks * 7);
  const mealSize = snap.mealSizes.find((m) => m.planId === snap.plans[0].id) ?? snap.mealSizes[0];
  const { publicId } = await createOrder({
    planKey: snap.plans[0].key,
    selections: {
      mealSizeId: mealSize.publicId,
      frequencyKey: "5_day",
      persons: 1,
      mealSlots: ["lunch"],
      includeSaturday: false,
      includeSunday: false,
      durationWeeks: 1,
      startDate: startDate.toISOString().slice(0, 10),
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

async function userIdByPhone(phone: string) {
  const [row] = await db.select({ id: users.id }).from(users).where(eq(users.phone, phone)).limit(1);
  return row.id;
}

const PHONE_A = "+16475550301";
const PHONE_B = "+16475550302";

describe("customer-deliveries.service (integration)", () => {
  beforeEach(reset);
  afterAll(reset);

  it("myDeliveries unions a user's subscriptions, date-ordered, tagged by order", async () => {
    const aOrder1 = await makeOrder(PHONE_A, "User A");
    const aOrder2 = await makeOrder(PHONE_A, "User A", 1); // same phone -> same user, second active order
    await makeOrder(PHONE_B, "User B");
    const userA = await userIdByPhone(PHONE_A);

    const rows = await myDeliveries(userA, FROM, UNTIL);
    expect(rows.every((r) => r.orderPublicId)).toBe(true);
    expect(new Set(rows.map((r) => r.orderPublicId))).toEqual(new Set([aOrder1.publicId, aOrder2.publicId]));
    const dates = rows.map((r) => r.deliveryDate);
    expect(dates).toEqual([...dates].sort());
  });

  it("myActiveSubscriptions returns only the caller's active/paused orders", async () => {
    const aOrder1 = await makeOrder(PHONE_A, "User A");
    const aOrder2 = await makeOrder(PHONE_A, "User A", 1);
    const bOrder = await makeOrder(PHONE_B, "User B");
    await ordersService.cancel(bOrder.publicId); // cancelled, and would also fail the userId scoping check
    const userA = await userIdByPhone(PHONE_A);

    const subs = await myActiveSubscriptions(userA);
    expect(new Set(subs.map((s) => s.publicId))).toEqual(new Set([aOrder1.publicId, aOrder2.publicId]));
    expect(subs.every((s) => ["active", "paused"].includes(s.status))).toBe(true);
    expect(subs.every((s) => s.displayStatus === "active")).toBe(true);
    expect(subs.every((s) => typeof s.mealSizeName === "string" && s.mealSizeName.length > 0)).toBe(true);
    expect(subs.every((s) => s.persons >= 1 && typeof s.categoryCounts === "object")).toBe(true);
  });

  it("hides rejected-payment plans from myActiveSubscriptions and tags payment review", async () => {
    const settled = await makeOrder(PHONE_A, "User A");
    const rejected = await makeOrder(PHONE_A, "User A", 1);
    const reviewing = await makeOrder(PHONE_A, "User A", 2);
    const userA = await userIdByPhone(PHONE_A);

    await db.update(payments).set({ status: "rejected" }).where(eq(payments.orderId, rejected.id));
    await db.update(payments).set({ status: "pending_verification" }).where(eq(payments.orderId, reviewing.id));

    const subs = await myActiveSubscriptions(userA);
    expect(new Set(subs.map((s) => s.publicId))).toEqual(new Set([settled.publicId, reviewing.publicId]));
    expect(subs.find((s) => s.publicId === settled.publicId)?.displayStatus).toBe("active");
    expect(subs.find((s) => s.publicId === reviewing.publicId)?.displayStatus).toBe("payment_review");
  });

  it("myAgendaDots returns per-day (order, status) for every plan in one range read", async () => {
    const o1 = await makeOrder(PHONE_A, "User A");
    const o2 = await makeOrder(PHONE_A, "User A", 2);
    const userA = await userIdByPhone(PHONE_A);
    const dots = await myAgendaDots(userA, "2000-01-01", "2100-01-01");
    const ids = new Set(Object.values(dots).flat().map((d) => d.orderId));
    expect(ids).toEqual(new Set([o1.publicId, o2.publicId]));
    expect(Object.keys(dots).every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))).toBe(true);
    const trucks = Object.entries(dots).flatMap(([date, ds]) => ds.filter((d) => d.truck).map((d) => [date, d.deliveryDate]));
    expect(trucks.length).toBeGreaterThan(0);
    expect(trucks.every(([eat, arrives]) => eat === arrives)).toBe(true);
    expect(Object.values(dots).flat().every((d) => d.covers.includes(d.deliveryDate))).toBe(true);
    expect(await myAgendaDots(userA, "2100-01-01", "2100-02-01")).toEqual({});
  });

  it("mySubscriptionWindows gives each plan its first, last and next delivery date as ISO strings", async () => {
    const aOrder1 = await makeOrder(PHONE_A, "User A");
    const aOrder2 = await makeOrder(PHONE_A, "User A", 2);
    const userA = await userIdByPhone(PHONE_A);

    const w = await mySubscriptionWindows(userA, "2000-01-01");
    for (const o of [aOrder1, aOrder2]) {
      expect(w[o.publicId]!.first).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(w[o.publicId]!.last >= w[o.publicId]!.first).toBe(true);
      expect(w[o.publicId]!.next).toBe(w[o.publicId]!.first);
    }
    expect(w[aOrder2.publicId]!.first > w[aOrder1.publicId]!.last).toBe(true);

    const afterEnd = await mySubscriptionWindows(userA, "2100-01-01");
    expect(afterEnd[aOrder1.publicId]!.next).toBeNull();
  });

  it("never returns another user's deliveries", async () => {
    await makeOrder(PHONE_A, "User A");
    const bOrder = await makeOrder(PHONE_B, "User B");
    const userA = await userIdByPhone(PHONE_A);

    const rows = await myDeliveries(userA, FROM, UNTIL);
    expect(rows.some((r) => r.orderPublicId === bOrder.publicId)).toBe(false);
  });

  it("filters by the plan's template when a mode is given (the /me/menu mode filter)", async () => {
    const order = await makeOrder(PHONE_A, "User A");
    const userA = await userIdByPhone(PHONE_A);
    expect((await myDeliveries(userA, FROM, UNTIL, "tiffin")).some((r) => r.orderPublicId === order.publicId)).toBe(true);
    expect(await myDeliveries(userA, FROM, UNTIL, "healthy")).toEqual([]);
  });

  it("excludes cancelled orders and cancelled deliveries", async () => {
    await makeOrder(PHONE_A, "User A");
    const aSecondOrder = await makeOrder(PHONE_A, "User A", 1);
    const userA = await userIdByPhone(PHONE_A);

    await ordersService.cancel(aSecondOrder.publicId);

    const rows = await myDeliveries(userA, FROM, UNTIL);
    expect(rows.some((r) => r.orderPublicId === aSecondOrder.publicId)).toBe(false);
  });

  it("assertOwnsDelivery throws NotFoundError for another user's delivery", async () => {
    await makeOrder(PHONE_A, "User A");
    const bOrder = await makeOrder(PHONE_B, "User B");
    const userA = await userIdByPhone(PHONE_A);
    const bDelivery = await firstDeliveryOf(bOrder);

    await expect(assertOwnsDelivery(userA, bDelivery.publicId)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("assertOwnsDelivery resolves for the owner", async () => {
    const aOrder = await makeOrder(PHONE_A, "User A");
    const userA = await userIdByPhone(PHONE_A);
    const aDelivery = await firstDeliveryOf(aOrder);

    await expect(assertOwnsDelivery(userA, aDelivery.publicId)).resolves.toBeUndefined();
  });

  it("assertOwnsDelivery throws NotFoundError for a non-existent public id", async () => {
    await makeOrder(PHONE_A, "User A");
    const userA = await userIdByPhone(PHONE_A);

    await expect(assertOwnsDelivery(userA, "dlv_doesnotexist")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("assertOwnsOrder throws NotFoundError for another user's order and resolves for the owner", async () => {
    const aOrder = await makeOrder(PHONE_A, "User A");
    const bOrder = await makeOrder(PHONE_B, "User B");
    const userA = await userIdByPhone(PHONE_A);

    await expect(assertOwnsOrder(userA, bOrder.publicId)).rejects.toBeInstanceOf(NotFoundError);
    await expect(assertOwnsOrder(userA, aOrder.publicId)).resolves.toBeUndefined();
    await expect(assertOwnsOrder(userA, "ord_doesnotexist")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("myPausePanel returns limits+usage for the owner, and IDOR-blocks another user", async () => {
    const aOrder = await makeOrder(PHONE_A, "User A");
    const bOrder = await makeOrder(PHONE_B, "User B");
    const userA = await userIdByPhone(PHONE_A);

    const panel = await myPausePanel(userA, aOrder.publicId);
    expect(panel.usage).toEqual({ count: 0, daysUsed: 0, hasOpenPause: false });
    expect(panel.limits).toHaveProperty("maxPauses");
    expect(panel.limits).toHaveProperty("maxPauseDaysTotal");
    expect(panel.limits).toHaveProperty("maxPauseStretchDays");

    await expect(myPausePanel(userA, bOrder.publicId)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("myCalendar (integration)", () => {
  beforeEach(reset);
  afterAll(reset);

  // Far-future Mondays so this suite never collides with makeOrder's nextWeekday()-derived
  // dates or with a real "today" — every date here is a deliberate, deterministic fixture.
  const THIS_MONDAY = (() => {
    const d = new Date(Date.now() + 30 * 86400000);
    d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7));
    return d.toISOString().slice(0, 10);
  })();
  const addDays = (iso: string, days: number) => {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  const TUE_THIS = addDays(THIS_MONDAY, 1);
  const NEXT_MONDAY = addDays(THIS_MONDAY, 7);
  const TUE_NEXT = addDays(NEXT_MONDAY, 1);

  async function seedOrder(phone: string) {
    const snap = await loadCatalogSnapshot();
    const plan = snap.plans.find((p) => p.key === "veg")!;
    const mealSize = snap.mealSizes.find((m) => m.key === "item5_regular_veg") ?? snap.mealSizes.find((m) => m.planId === plan.id)!;
    const [u] = await db.insert(users).values({ email: `u${Math.random().toString(36).slice(2)}@test.invalid`,  phone, role: "user" }).returning();
    const [order] = await db.insert(orders).values({
      userId: u.id, planId: plan.id, mealSizeId: mealSize.id,
      frequencyId: snap.frequencies.find((f) => f.key === "5_day")!.id, persons: 1, mealSlots: ["lunch"],
      categoryCounts: { sabzi: 2, rice: 1 },
      durationWeeks: 2, startDate: THIS_MONDAY, tiffinCount: 10, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "100.00", status: "active",
      deploymentId: `SUB-CAL-${phone.slice(-4)}`, fullName: "T", addressLine: "1", city: "Toronto", postalCode: "M5V 2T6",
    }).returning();
    return { userId: u.id, order, plan };
  }

  async function seedThisWeekMenu(_planType: "tiffin" | "healthy") {
    const [week] = await db.insert(menuWeeks).values({
      weekStart: THIS_MONDAY, status: "released", orderCutoff: Date.now() + 999_999_999,
    }).returning();
    const [sabziDefault] = await db.insert(dishes).values({ planId: await testPlanId(), name: "Paneer Sabzi", category: "sabzi" }).returning();
    await attachDishToPlans(sabziDefault.id);
    const [sabziAlt] = await db.insert(dishes).values({ planId: await testPlanId(), name: "Aloo Sabzi", category: "sabzi" }).returning();
    await attachDishToPlans(sabziAlt.id);
    const [riceDefault] = await db.insert(dishes).values({ planId: await testPlanId(), name: "Jeera Rice", category: "rice" }).returning();
    await attachDishToPlans(riceDefault.id);
    await db.insert(menuItems).values([
      { menuWeekId: week.id, dayOfWeek: "mon", categoryId: await categoryIdFor("sabzi"), dishId: sabziDefault.id, isDefault: true },
      { menuWeekId: week.id, dayOfWeek: "mon", categoryId: await categoryIdFor("sabzi"), dishId: sabziAlt.id, isDefault: false },
      { menuWeekId: week.id, dayOfWeek: "mon", categoryId: await categoryIdFor("rice"), dishId: riceDefault.id, isDefault: true },
      { menuWeekId: week.id, dayOfWeek: "tue", categoryId: await categoryIdFor("sabzi"), dishId: sabziDefault.id, isDefault: true },
      { menuWeekId: week.id, dayOfWeek: "tue", categoryId: await categoryIdFor("sabzi"), dishId: sabziAlt.id, isDefault: false },
      { menuWeekId: week.id, dayOfWeek: "tue", categoryId: await categoryIdFor("rice"), dishId: riceDefault.id, isDefault: true },
    ]);
    return { week, sabziDefault, sabziAlt, riceDefault };
  }

  it("returns one cell per delivery day, locked correctly, pick overrides default, and shows unreleased weeks without menu", async () => {
    const { userId, order, plan } = await seedOrder("+16475550401");
    const { week, sabziAlt, riceDefault } = await seedThisWeekMenu(plan.planType);

    // Next week's menu is still draft — its delivery day must not appear at all.
    await db.insert(menuWeeks).values({ weekStart: NEXT_MONDAY, status: "draft", orderCutoff: Date.now() + 999_999_999 });

    await db.insert(deliveries).values([
      { orderId: order.id, deliveryDate: THIS_MONDAY, cutoffAt: Date.now() - 1000 }, // cutoff already passed
      { orderId: order.id, deliveryDate: TUE_THIS, cutoffAt: Date.now() + 999_999_999 },
      { orderId: order.id, deliveryDate: TUE_NEXT, cutoffAt: Date.now() + 999_999_999 },
    ]);

    // Subscriber overrode Monday's sabzi pick away from the default.
    await db.insert(mealSelections).values({
      orderId: order.id, menuWeekId: week.id, dayOfWeek: "mon", categoryId: await categoryIdFor("sabzi"), personIndex: 1, pickIndex: 1, dishId: sabziAlt.id,
    });

    const cells = await myCalendar(userId, order.publicId, { from: THIS_MONDAY, until: TUE_NEXT });

    expect(cells.map((c) => c.date)).toEqual([THIS_MONDAY, TUE_THIS, TUE_NEXT]);
    expect(cells.filter((c) => c.menuWeekId === week.publicId)).toHaveLength(2);
    const nextWeek = cells.find((c) => c.date === TUE_NEXT)!;
    expect(nextWeek.menuWeekId).toBeNull();
    expect(nextWeek.options).toEqual([]);

    const monday = cells.find((c) => c.date === THIS_MONDAY)!;
    expect(monday.status).toBe("scheduled");
    expect(monday.isMakeup).toBe(false);
    expect(monday.locked).toBe(true); // cutoff already passed
    const mondaySabzi = monday.meal!.find((c) => c.category === "sabzi")!;
    expect(mondaySabzi.picks[0].dishId).toBe(sabziAlt.id); // pick overrides default
    expect(mondaySabzi.picks[0].isDefaulted).toBe(false);
    const mondayRice = monday.meal!.find((c) => c.category === "rice")!;
    expect(mondayRice.picks[0].dishId).toBe(riceDefault.id); // non-selectable -> always default
    expect(monday.options.some((o) => o.category === "sabzi")).toBe(true); // pre-cutoff day has options
    expect(monday.options.some((o) => o.category === "rice")).toBe(false); // rice isn't selectable

    const tuesday = cells.find((c) => c.date === TUE_THIS)!;
    expect(tuesday.locked).toBe(false);
    const tueSabzi = tuesday.meal!.find((c) => c.category === "sabzi")!;
    expect(tueSabzi.picks[0].isDefaulted).toBe(true); // no override -> default fallback
    expect(tuesday.options.length).toBeGreaterThan(0); // pre-cutoff day -> non-empty options
  });

  it("includes a next-week delivery day once that week's menu is released", async () => {
    const { userId, order, plan } = await seedOrder("+16475550402");
    await seedThisWeekMenu(plan.planType);
    const { week: nextWeek, sabziDefault } = await (async () => {
      const [week] = await db.insert(menuWeeks).values({
        weekStart: NEXT_MONDAY, status: "released", orderCutoff: Date.now() + 999_999_999,
      }).returning();
      const [sabziDefault] = await db.insert(dishes).values({ planId: await testPlanId(), name: "Bhindi Sabzi", category: "sabzi" }).returning();
    await attachDishToPlans(sabziDefault.id);
      await db.insert(menuItems).values({ menuWeekId: week.id, dayOfWeek: "tue", categoryId: await categoryIdFor("sabzi"), dishId: sabziDefault.id, isDefault: true });
      return { week, sabziDefault };
    })();

    await db.insert(deliveries).values([
      { orderId: order.id, deliveryDate: TUE_THIS, cutoffAt: Date.now() + 999_999_999 },
      { orderId: order.id, deliveryDate: TUE_NEXT, cutoffAt: Date.now() + 999_999_999 },
    ]);

    const cells = await myCalendar(userId, order.publicId, { from: THIS_MONDAY, until: TUE_NEXT });

    expect(cells.map((c) => c.date)).toContain(TUE_NEXT);
    const nextTue = cells.find((c) => c.date === TUE_NEXT)!;
    expect(nextTue.meal!.find((c) => c.category === "sabzi")?.picks[0].dishId).toBe(sabziDefault.id);
    void nextWeek;
  });

  it("IDOR-blocks a caller who does not own the order", async () => {
    const { order, plan } = await seedOrder("+16475550403");
    await seedThisWeekMenu(plan.planType);
    await db.insert(deliveries).values({ orderId: order.id, deliveryDate: THIS_MONDAY, cutoffAt: Date.now() + 999_999_999 });
    const { userId: otherUserId } = await seedOrder("+16475550404");

    await expect(myCalendar(otherUserId, order.publicId, { from: THIS_MONDAY, until: TUE_NEXT })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("meal plans in the customer calendar", () => {
  beforeEach(resetQuantity);
  afterAll(resetQuantity);

  const S = startSunday();
  const range = { from: S, until: addDaysIso(S, 20) };
  const sundayOnly = () => makeQuantityOrder({ split: [7], weekdays: ["sun"] });

  it("shows the calculated split instead of a day menu", async () => {
    const health = await seedHealth();
    await releaseHealthWeek(S, health.dishIds);
    const order = await sundayOnly();
    const [day] = await myCalendar(order.userId!, order.publicId, range);
    expect(day!.meals?.state).toBe("calculated");
    expect(day!.meals?.dishes.map((d) => [d.name, d.chosen, d.auto])).toEqual([0, 1, 2, 3, 4].map((i) => [`Fx Meal ${i}`, 0, i < 2 ? 2 : 1]));
    expect(day).toMatchObject({ meal: null, options: [], eatingDays: [], carriedMeals: {} });
  });

  it("past the cutoff, the calendar lists every dish on the menu, zeros included", async () => {
    const health = await seedHealth();
    await releaseHealthWeek(S, health.dishIds);
    const order = await sundayOnly();
    const [delivery] = await listDeliveries(order.id);
    await db.insert(deliveryDishPicks).values({ deliveryId: delivery!.id, dishId: health.dishIds[0]!, quantity: 7 });
    await db.update(deliveries).set({ cutoffAt: Date.now() - 60_000 }).where(eq(deliveries.id, delivery!.id));
    const [day] = await myCalendar(order.userId!, order.publicId, range);
    expect(day!.meals?.state).toBe("saved");
    expect(day!.meals?.dishes.map((d) => [d.name, d.chosen, d.auto])).toEqual([0, 1, 2, 3, 4].map((i) => [`Fx Meal ${i}`, i === 0 ? 7 : 0, 0]));
  });

  it("keeps the day when the week has no released menu", async () => {
    const order = await sundayOnly();
    const [day] = await myCalendar(order.userId!, order.publicId, range);
    expect(day!.date).toBe(S);
    expect(day!.meals).toEqual({ state: "no-menu", units: 7, dishes: [] });
  });

  it("keeps Sunday as a delivery weekday and reports the weekly limits", async () => {
    const order = await sundayOnly();
    const counts = await orderTiffinCounts(order.publicId);
    expect(counts.deliveryWeekdays).toEqual(["sun"]);
    expect(counts.quantity).toEqual({ weeklyUnits: 7, maxWeeks: 2 });
    const dayOrder = await makeOrder("+16475550181", "Day Buyer");
    expect((await orderTiffinCounts(dayOrder.publicId)).quantity).toBeNull();
  });

  it("describes the split on the subscription", async () => {
    const order = await makeQuantityOrder({ split: [3, 4], weekdays: ["wed", "sun"] });
    await db.update(orders).set({ status: "active" }).where(eq(orders.id, order.id));
    const [sub] = await myActiveSubscriptions(order.userId!);
    expect(sub).toMatchObject({ ordering: "quantity", unitsPerDelivery: [3, 4], weeklyUnits: 7, sundayWeek: true });
    const dayOrder = await makeOrder("+16475550182", "Day Buyer");
    const [plain] = await myActiveSubscriptions(dayOrder.userId!);
    expect(plain).toMatchObject({ ordering: "days", unitsPerDelivery: null, weeklyUnits: 0, sundayWeek: false });
  });

  it("counts the whole delivery that moved in", async () => {
    const order = await makeQuantityOrder({ split: [3, 4], weekdays: ["wed", "sun"] });
    const rows = await db.select().from(deliveries).where(eq(deliveries.orderId, order.id)).orderBy(asc(deliveries.deliveryDate));
    const wednesday = rows.find((r) => r.deliveryDate === addDaysIso(S, 3))!;
    await rescheduleDelivery(wednesday.publicId, S, null);
    const calendar = await myCalendar(order.userId!, order.publicId, range);
    expect(calendar.find((d) => d.date === S)!.movesIn?.[0]).toMatchObject({ units: 3 });
  });
});
