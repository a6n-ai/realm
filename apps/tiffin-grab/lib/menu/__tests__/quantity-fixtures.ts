import { eq, inArray, like } from "drizzle-orm";
import { nextWeekday } from "@foundry/commons";
import { addDaysIso } from "@foundry/commons/util/dates";
import { db } from "@/db/client";
import {
  categoryPlans, deliveries, deliveryDishPicks, deliveryFrequencies, dishCategories, dishes, inquiries, inquiryActivities, ledgerEntries,
  mealSizeItems, mealSizes, menuItems, menuWeeks, orderActivities, orders, payments, plans, trialSettings,
} from "@/db/schema";
import type { DayOfWeek } from "@/db/schema/enums";
import { deleteNonSystemUsers, ensureSystemUser } from "@/db/test-helpers";
import { invalidateCatalogSnapshot, loadCatalogSnapshot } from "@/lib/catalog/load";
import { materializeDeliveries } from "@/lib/deliveries/deliveries.service";
import { invalidateDishCategories } from "@/lib/menu/dish-category-ref";
import { menuService } from "@/lib/menu/menu.service";
import { weekStartFor } from "@/lib/menu/week";
import { createOrder } from "@/lib/orders/create-order";

// Local Health rows for quantity-order tests. Everything is removed again by resetQuantity, because other
// suites take `snapshot.plans[0]` and must not meet a Health plan.
const KEY = "fx-health";
const FREQ = { sun: `${KEY}-sun`, sun_wed: `${KEY}-sun-wed` } as const;
export const FX = { plan: KEY, mealSize: `${KEY}-meal`, freq: FREQ } as const;

export type Health = { foodCategory: "healthy"; planId: bigint; mealSizeId: bigint; dishIds: bigint[] };

async function invalidate() {
  await invalidateDishCategories();
  await invalidateCatalogSnapshot();
}

export async function resetQuantity(): Promise<void> {
  // A Health trial setting points at a Health option, which is deleted below.
  await db.delete(trialSettings).where(eq(trialSettings.foodCategory, "healthy"));
  await db.delete(deliveries);
  await db.delete(ledgerEntries);
  await db.delete(orderActivities);
  await db.delete(inquiryActivities);
  await db.delete(inquiries);
  await db.delete(payments);
  await db.delete(orders);
  await deleteNonSystemUsers();
  await db.delete(menuWeeks).where(eq(menuWeeks.foodCategory, "healthy"));
  const [plan] = await db.select({ id: plans.id }).from(plans).where(eq(plans.key, KEY));
  if (plan) {
    const owned = await db.select({ id: dishes.id }).from(dishes).where(eq(dishes.planId, plan.id));
    if (owned.length) await db.delete(menuItems).where(inArray(menuItems.dishId, owned.map((d) => d.id)));
    await db.delete(mealSizes).where(eq(mealSizes.planId, plan.id));
    await db.delete(dishes).where(eq(dishes.planId, plan.id));
    await db.delete(categoryPlans).where(eq(categoryPlans.planId, plan.id));
    await db.delete(plans).where(eq(plans.id, plan.id));
  }
  const strays = db.select({ id: dishes.id }).from(dishes).where(like(dishes.name, "Fx %"));
  await db.delete(menuItems).where(inArray(menuItems.dishId, strays));
  await db.delete(dishes).where(like(dishes.name, "Fx %"));
  await db.delete(dishCategories).where(eq(dishCategories.key, "meals"));
  await db.delete(deliveryFrequencies).where(like(deliveryFrequencies.key, `${KEY}-%`));
  await invalidate();
}

export async function seedHealth(): Promise<Health> {
  const [existing] = await db.select({ id: plans.id }).from(plans).where(eq(plans.key, KEY));
  if (existing) {
    const [size] = await db.select({ id: mealSizes.id }).from(mealSizes).where(eq(mealSizes.key, `${KEY}-meal`));
    const owned = await db.select({ id: dishes.id }).from(dishes).where(eq(dishes.planId, existing.id)).orderBy(dishes.name);
    return { foodCategory: "healthy", planId: existing.id, mealSizeId: size!.id, dishIds: owned.map((d) => d.id) };
  }
  const [veg] = await db.select().from(plans).where(eq(plans.key, "veg"));
  const [plan] = await db.insert(plans).values({ ...veg!, id: undefined, publicId: undefined, key: KEY, name: "Fx Health", foodCategory: "healthy", planType: "healthy", allowedStartDays: ["sun"] } as typeof plans.$inferInsert).returning();
  const [thali] = await db.select().from(mealSizes).where(eq(mealSizes.key, "small_thali"));
  const [size] = await db.insert(mealSizes).values({ ...thali!, id: undefined, publicId: undefined, key: `${KEY}-meal`, name: "Fx Meal", planId: plan!.id, basePrice: "15.00" } as typeof mealSizes.$inferInsert).returning();
  const [sabzi] = await db.select().from(dishCategories).where(eq(dishCategories.key, "sabzi"));
  const [category] = await db.insert(dishCategories).values({ ...sabzi!, id: undefined, publicId: undefined, key: "meals", label: "Meals", sortOrder: 50, weekend: true, tuUnitType: "count", tuUnitSize: "1", tuUnitLabel: "meal" } as typeof dishCategories.$inferInsert).returning();
  await db.insert(categoryPlans).values({ categoryId: category!.id, planId: plan!.id } as typeof categoryPlans.$inferInsert);
  await db.insert(mealSizeItems).values({ mealSizeId: size!.id, name: "Meals", category: "meals", planId: plan!.id, tuAmount: "1" } as typeof mealSizeItems.$inferInsert);
  const rows = await db.insert(dishes).values([0, 1, 2, 3, 4].map((i) => ({ name: `Fx Meal ${i}`, category: "meals", planId: plan!.id }) as typeof dishes.$inferInsert)).returning({ id: dishes.id, name: dishes.name });
  const [five] = await db.select().from(deliveryFrequencies).where(eq(deliveryFrequencies.key, "5_day"));
  await db.insert(deliveryFrequencies).values([
    { ...five!, id: undefined, publicId: undefined, key: FREQ.sun, name: "Fx Sunday", daysPerWeek: 1, weekdays: ["sun"], foodCategory: "healthy" },
    { ...five!, id: undefined, publicId: undefined, key: FREQ.sun_wed, name: "Fx Sunday and Wednesday", daysPerWeek: 2, weekdays: ["wed", "sun"], foodCategory: "healthy" },
  ] as (typeof deliveryFrequencies.$inferInsert)[]);
  await invalidate();
  return { foodCategory: "healthy", planId: plan!.id, mealSizeId: size!.id, dishIds: rows.sort((a, b) => a.name.localeCompare(b.name)).map((d) => d.id) };
}

/** The released Health week holding `date`, with one item per dish on its start day, in the given order. */
export async function releaseHealthWeek(date: string, dishIds: bigint[]): Promise<bigint> {
  const weekStart = weekStartFor(date, "healthy");
  const [category] = await db.select({ id: dishCategories.id }).from(dishCategories).where(eq(dishCategories.key, "meals"));
  const [week] = await db.insert(menuWeeks).values({ weekStart, foodCategory: "healthy", status: "released", orderCutoff: Date.now() }).returning({ id: menuWeeks.id });
  if (dishIds.length) {
    await db.insert(menuItems).values(dishIds.map((dishId, position) => ({ menuWeekId: week!.id, dayOfWeek: "mon" as const, categoryId: category!.id, dishId, position })));
  }
  return week!.id;
}

/** The first Sunday at least 7 days ahead. */
export function startSunday(): string {
  const from = addDaysIso(new Date().toISOString().slice(0, 10), 7);
  return addDaysIso(from, (7 - new Date(`${from}T00:00:00Z`).getUTCDay()) % 7);
}

/** Written as a seeded day order, then turned into a quantity order. */
export async function makeQuantityOrder(o: { split: number[]; weekdays: ("sun" | "wed")[]; weeks?: number; trial?: boolean; draftDishPicks?: { delivery: number; dishId: string; quantity: number }[] }) {
  const health = await seedHealth();
  await ensureSystemUser();
  const snap = await loadCatalogSnapshot();
  const { publicId } = await createOrder({
    planKey: "veg",
    selections: { mealSizeId: snap.mealSizes.find((m) => m.key === "small_thali")!.publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 1, startDate: nextWeekday(new Date(Date.now() + 7 * 86_400_000)).toISOString().slice(0, 10) },
    contact: { email: `fx${Math.random().toString(36).slice(2)}@test.invalid`, fullName: "Meal Buyer", phone: `+1647555${String(Math.floor(Math.random() * 9000) + 1000)}`, addressLine: "1 St", city: "Toronto", postalCode: "M5V 2T6" },
  });
  const [created] = await db.select().from(orders).where(eq(orders.publicId, publicId));
  await db.delete(deliveries).where(eq(deliveries.orderId, created!.id));
  const key = o.weekdays.length === 2 ? FREQ.sun_wed : FREQ.sun;
  const [freq] = await db.select({ id: deliveryFrequencies.id }).from(deliveryFrequencies).where(eq(deliveryFrequencies.key, key));
  const weeks = o.trial ? 1 : (o.weeks ?? 1);
  const [order] = await db.update(orders).set({
    planId: health.planId, mealSizeId: health.mealSizeId, frequencyId: freq!.id,
    ordering: "quantity", unitsPerDelivery: o.split, eatingDays: null, includeSaturday: false, includeSunday: false, persons: 1,
    durationWeeks: weeks, startDate: startSunday(), tiffinCount: o.split.reduce((a, b) => a + b, 0) * weeks,
    trialLength: o.trial ? 1 : null, trialWeekdays: o.trial ? (["sun"] satisfies DayOfWeek[]) : null,
    draftDishPicks: o.draftDishPicks ?? null,
  }).where(eq(orders.id, created!.id)).returning();
  await db.transaction((tx) => materializeDeliveries(tx, order!));
  const [fresh] = await db.select().from(orders).where(eq(orders.id, order!.id));
  return fresh!;
}

/** The order turned active with a settled payment, which the kitchen's lists require. */
export async function payOrder(orderId: bigint) {
  const [order] = await db.update(orders).set({ status: "active" }).where(eq(orders.id, orderId)).returning();
  const updated = await db.update(payments).set({ status: "simulated_paid" }).where(eq(payments.orderId, orderId)).returning();
  if (!updated.length) await db.insert(payments).values({ orderId, amount: order!.total, status: "simulated_paid", method: "simulated", capturedAt: Date.now() });
  return order!;
}

/** A paid 7-meal Sunday delivery past its cutoff; with a released week, the first dish is chosen twice. */
export async function paidMealDelivery({ released = true } = {}) {
  const health = await seedHealth();
  if (released) await releaseHealthWeek(startSunday(), health.dishIds);
  const order = await payOrder((await makeQuantityOrder({ split: [7], weekdays: ["sun"] })).id);
  const [delivery] = await db.update(deliveries).set({ cutoffAt: Date.now() - 1000 }).where(eq(deliveries.orderId, order.id)).returning();
  if (released) await db.insert(deliveryDishPicks).values({ deliveryId: delivery!.id, dishId: health.dishIds[0]!, quantity: 2 });
  await menuService.evictPublishedCache();
  return { order, delivery: delivery!, health };
}

/** A paid Indian day order with a single delivery on `date`, to sit beside a meal delivery. */
export async function paidDayDelivery(date: string, delivery: Partial<typeof deliveries.$inferInsert> = {}) {
  await ensureSystemUser();
  const snap = await loadCatalogSnapshot();
  const { publicId } = await createOrder({
    planKey: "veg",
    selections: { mealSizeId: snap.mealSizes.find((m) => m.key === "small_thali")!.publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 1, startDate: nextWeekday(new Date(Date.now() + 7 * 86_400_000)).toISOString().slice(0, 10) },
    contact: { email: `fx${Math.random().toString(36).slice(2)}@test.invalid`, fullName: "Day Buyer", phone: `+1647555${String(Math.floor(Math.random() * 9000) + 1000)}`, addressLine: "1 St", city: "Toronto", postalCode: "M5V 2T6" },
  });
  const [created] = await db.select().from(orders).where(eq(orders.publicId, publicId));
  const order = await payOrder(created!.id);
  await db.delete(deliveries).where(eq(deliveries.orderId, order.id));
  await db.insert(deliveries).values({ orderId: order.id, deliveryDate: date, status: "scheduled", cutoffAt: Date.now() + 1e9, ...delivery });
  return order;
}

/** A two-week meal order: dish 0 chosen twice (plus one automatic) and dish 1 once; dish 2 chosen on a paused delivery. */
export async function pickedMealOrder() {
  const health = await seedHealth();
  const order = await payOrder((await makeQuantityOrder({ split: [7], weekdays: ["sun"], weeks: 2 })).id);
  const [first, second] = await db.select().from(deliveries).where(eq(deliveries.orderId, order.id)).orderBy(deliveries.deliveryDate);
  await db.update(deliveries).set({ status: "paused" }).where(eq(deliveries.id, second!.id));
  await db.insert(deliveryDishPicks).values([
    { deliveryId: first!.id, dishId: health.dishIds[0]!, quantity: 2, autoQuantity: 1 },
    { deliveryId: first!.id, dishId: health.dishIds[1]!, quantity: 1 },
    { deliveryId: second!.id, dishId: health.dishIds[2]!, quantity: 5 },
  ]);
  return { order, health, first: first! };
}
