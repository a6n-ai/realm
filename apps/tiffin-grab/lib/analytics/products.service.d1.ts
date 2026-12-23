import { round2 } from "@foundry/commons/util/money";
import { and, eq, gt, ne, sql, type AnyColumn } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import type { SizeSale } from "@/lib/analytics/size-treemap";
import { revenueBy } from "./metrics/money.d1";
import { dateWhere, intCount, noOrgs, ordersScope, ranOrders } from "./metrics/scope.d1";
import { deliveryWhere } from "./operations.service.d1";
import {
  dietOrder,
  TIER_LABELS,
  tierOrder,
  type AddonSale,
  type PaidTierDietRow,
  type PaidTierRow,
  type ProductSale,
  type ProductStats,
} from "./products.service.pure";

export {
  dietOrder,
  tierOrder,
  type AddonSale,
  type PaidTierDietRow,
  type PaidTierRow,
  type ProductSale,
  type ProductStats,
};

/** Orders created in range and scope, minus cancelled orders nobody paid for (they never ran). */
function selectionOrderIds(scope: AnalyticsScope, orderId: AnyColumn = s.mealSelections.orderId) {
  return sql`${orderId} in (
    select ${s.orders.id} from ${s.orders}
    where ${and(
      ordersScope(scope),
      dateWhere(s.orders.createdAt, { fromMs: scope.fromMs, toMs: scope.toMs }),
      ranOrders,
    )}
  )`;
}

/** Meals the customer chose (never the automatic ones) on scheduled deliveries of the same orders. */
const chosenMealWhere = (scope: AnalyticsScope) =>
  and(gt(s.deliveryDishPicks.quantity, 0), eq(s.deliveries.status, "scheduled"), selectionOrderIds(scope, s.deliveries.orderId));

const mealPickSum = sql<number>`cast(coalesce(sum(${s.deliveryDishPicks.quantity}), 0) as integer)`;

async function dishTotals(db: Db, scope: AnalyticsScope) {
  const columns = {
    dish: s.dishes.name,
    category: sql<string>`min(${s.dishCategories.label})`,
    plan: sql<string>`min(${s.plans.name})`,
  };
  const [days, meals] = await Promise.all([
    db
      .select({ ...columns, n: intCount })
      .from(s.mealSelections)
      .innerJoin(s.dishes, eq(s.mealSelections.dishId, s.dishes.id))
      .innerJoin(s.dishCategories, eq(s.mealSelections.categoryId, s.dishCategories.id))
      .innerJoin(s.plans, eq(s.dishes.planId, s.plans.id))
      .where(selectionOrderIds(scope))
      .groupBy(s.dishes.name),
    db
      .select({ ...columns, n: mealPickSum })
      .from(s.deliveryDishPicks)
      .innerJoin(s.deliveries, eq(s.deliveryDishPicks.deliveryId, s.deliveries.id))
      .innerJoin(s.dishes, eq(s.deliveryDishPicks.dishId, s.dishes.id))
      .innerJoin(s.dishCategories, eq(s.dishes.category, s.dishCategories.key))
      .innerJoin(s.plans, eq(s.dishes.planId, s.plans.id))
      .where(chosenMealWhere(scope))
      .groupBy(s.dishes.name),
  ]);
  const byName = new Map(days.map((r) => [r.dish, { ...r, n: Number(r.n) }]));
  for (const m of meals) {
    const n = Number(m.n);
    const hit = byName.get(m.dish);
    if (hit) hit.n += n;
    else byName.set(m.dish, { ...m, n });
  }
  return [...byName.values()].sort((a, b) => b.n - a.n || a.dish.localeCompare(b.dish));
}

export async function getProductStats(db: Db, scope: AnalyticsScope): Promise<ProductStats> {
  if (noOrgs(scope)) return { totalSelections: 0, distinctDishes: 0, ordersWithPicks: 0, topDish: null };
  const selectionWhere = selectionOrderIds(scope);
  const counts = {
    distinctDishes: sql<number>`cast(count(distinct ${s.mealSelections.dishId}) as integer)`,
    ordersWithPicks: sql<number>`cast(count(distinct ${s.mealSelections.orderId}) as integer)`,
  };
  const [[days], [meals], top] = await Promise.all([
    db.select({ total: intCount, ...counts }).from(s.mealSelections).where(selectionWhere),
    db
      .select({
        total: mealPickSum,
        distinctDishes: sql<number>`cast(count(distinct ${s.deliveryDishPicks.dishId}) as integer)`,
        ordersWithPicks: sql<number>`cast(count(distinct ${s.deliveries.orderId}) as integer)`,
      })
      .from(s.deliveryDishPicks)
      .innerJoin(s.deliveries, eq(s.deliveryDishPicks.deliveryId, s.deliveries.id))
      .where(chosenMealWhere(scope)),
    dishTotals(db, scope),
  ]);
  return {
    totalSelections: Number(days?.total ?? 0) + Number(meals?.total ?? 0),
    distinctDishes: Number(days?.distinctDishes ?? 0) + Number(meals?.distinctDishes ?? 0),
    ordersWithPicks: Number(days?.ordersWithPicks ?? 0) + Number(meals?.ordersWithPicks ?? 0),
    topDish: top[0]?.dish ?? null,
  };
}

export async function getTopDishes(db: Db, limit = 8, scope: AnalyticsScope) {
  if (noOrgs(scope)) return [];
  return (await dishTotals(db, scope)).slice(0, limit);
}

/** Orders in range and scope by order date, cancelled orders left out (paid or not: they never ran). */
function liveOrders(scope: AnalyticsScope) {
  return and(ordersScope(scope), dateWhere(s.orders.createdAt, scope), ne(s.orders.status, "cancelled"));
}

/** Add-on lines sold, by order date; amount is the pre-tax line amount stored on the order. Biggest first. */
export async function getAddonSales(db: Db, scope: AnalyticsScope): Promise<AddonSale[]> {
  if (noOrgs(scope)) return [];
  // order_addons.amount is stored in integer cents (scale 2).
  const rows = await db
    .select({
      name: s.orderAddons.addonName,
      qty: sql<number>`cast(coalesce(sum(${s.orderAddons.qty}), 0) as integer)`,
      amountCents: sql<number>`cast(coalesce(sum(${s.orderAddons.amount}), 0) as integer)`,
    })
    .from(s.orderAddons)
    .innerJoin(s.orders, eq(s.orderAddons.orderId, s.orders.id))
    .where(liveOrders(scope))
    .groupBy(s.orderAddons.addonName)
    .orderBy(sql`sum(${s.orderAddons.amount}) desc`);
  return rows.map((r) => ({ name: r.name, qty: Number(r.qty), amount: round2(Number(r.amountCents) / 100) }));
}

/**
 * Orders (order date, cancelled left out) per meal size and duration, with the net revenue of the same
 * size and duration by payment date. The two windows differ, as the card's info says.
 */
export async function getProductSales(db: Db, scope: AnalyticsScope): Promise<ProductSale[]> {
  if (noOrgs(scope)) return [];
  const [counts, buckets] = await Promise.all([
    db
      .select({ key: s.mealSizes.key, name: s.mealSizes.name, weeks: s.orders.durationWeeks, n: intCount })
      .from(s.orders)
      .innerJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
      .where(liveOrders(scope))
      .groupBy(s.mealSizes.key, s.mealSizes.name, s.orders.durationWeeks),
    revenueBy(db, scope, "mealSizeWeeks"),
  ]);
  const net = new Map(buckets.map((b) => [b.key, b.net]));
  return counts
    .map((c) => ({ size: c.name, weeks: c.weeks, orders: Number(c.n), revenue: net.get(`${c.key}|${c.weeks}`) ?? 0 }))
    .sort((a, b) => b.orders - a.orders || b.revenue - a.revenue);
}

const distinctUsers = sql<number>`cast(count(distinct ${s.orders.userId}) as integer)`;

/** Customers who picked dishes on orders in range, against customers with a scheduled delivery in range. */
export async function getPickers(db: Db, scope: AnalyticsScope) {
  if (noOrgs(scope)) return { pickers: 0, customers: 0 };
  const [pickersRows, [customersRow]] = await Promise.all([
    db.all<{ n: number }>(sql`
      select cast(count(user_id) as integer) as n from (
        select ${s.orders.userId} as user_id
        from ${s.mealSelections}
        inner join ${s.orders} on ${s.mealSelections.orderId} = ${s.orders.id}
        where ${selectionOrderIds(scope)}
        union
        select ${s.orders.userId} as user_id
        from ${s.deliveryDishPicks}
        inner join ${s.deliveries} on ${s.deliveryDishPicks.deliveryId} = ${s.deliveries.id}
        inner join ${s.orders} on ${s.deliveries.orderId} = ${s.orders.id}
        where ${chosenMealWhere(scope)}
      ) as picked
    `),
    db
      .select({ n: distinctUsers })
      .from(s.deliveries)
      .innerJoin(s.orders, eq(s.deliveries.orderId, s.orders.id))
      .where(and(eq(s.deliveries.status, "scheduled"), deliveryWhere(scope))),
  ]);
  return { pickers: Number(pickersRows[0]?.n ?? 0), customers: Number(customersRow?.n ?? 0) };
}

/** Tiffins delivered (scheduled units, by delivery date) per plan and meal size, custom sizes included. */
export async function tiffinsBySize(db: Db, scope: AnalyticsScope) {
  if (noOrgs(scope)) return [];
  const rows = await db
    .select({
      plan: s.plans.name,
      key: s.mealSizes.key,
      name: s.mealSizes.name,
      custom: s.mealSizes.custom,
      tiffins: sql<number>`cast(coalesce(sum(${s.deliveries.tiffinUnits}), 0) as integer)`,
    })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.deliveries.orderId, s.orders.id))
    .innerJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
    .innerJoin(s.plans, eq(s.mealSizes.planId, s.plans.id))
    .where(and(eq(s.deliveries.status, "scheduled"), deliveryWhere(scope)))
    .groupBy(s.plans.name, s.mealSizes.key, s.mealSizes.name, s.mealSizes.custom);
  return rows.map((r) => ({ ...r, tiffins: Number(r.tiffins) }));
}

/**
 * Net revenue (payment date) and tiffins (delivery date) per meal size, custom sizes included, so the revenue column
 * sums to the Revenue tab's net. A size with money but no deliveries in range (or the reverse) still gets a row.
 */
export async function getSizeSales(db: Db, scope: AnalyticsScope): Promise<SizeSale[]> {
  if (noOrgs(scope)) return [];
  const [buckets, tiffins, sizes] = await Promise.all([
    revenueBy(db, scope, "mealSize"),
    tiffinsBySize(db, scope),
    db
      .select({ key: s.mealSizes.key, name: s.mealSizes.name, custom: s.mealSizes.custom, plan: s.plans.name })
      .from(s.mealSizes)
      .innerJoin(s.plans, eq(s.mealSizes.planId, s.plans.id)),
  ]);
  const byKey = new Map(sizes.map((sz) => [sz.key, sz]));
  const out = new Map<string, SizeSale>();
  const row = (key: string) => {
    const sz = byKey.get(key);
    const existing = out.get(key);
    if (existing) return existing;
    const made = { plan: sz?.plan ?? "Other", size: sz?.name ?? "Unknown size", custom: sz?.custom ?? false, revenue: 0, tiffins: 0 };
    out.set(key, made);
    return made;
  };
  for (const b of buckets) row(b.key).revenue += b.net;
  for (const t of tiffins) row(t.key).tiffins += t.tiffins;
  return [...out.values()];
}

async function paidByMealSize(db: Db, scope: AnalyticsScope) {
  if (noOrgs(scope)) return [];
  const [buckets, sizes] = await Promise.all([
    revenueBy(db, scope, "mealSize"),
    db
      .select({ key: s.mealSizes.key, name: s.mealSizes.name, tier: s.mealSizes.tier, custom: s.mealSizes.custom, plan: s.plans.name })
      .from(s.mealSizes)
      .innerJoin(s.plans, eq(s.mealSizes.planId, s.plans.id)),
  ]);
  const byKey = new Map(sizes.map((sz) => [sz.key, sz]));
  return buckets.map((b) => {
    const sz = byKey.get(b.key);
    const size = { key: b.key, name: sz?.name ?? "Unknown size", plan: sz?.plan ?? "Other", tier: sz && !sz.custom ? sz.tier : "custom" };
    return { size, bucket: b };
  });
}

export async function getPaidByTier(db: Db, scope: AnalyticsScope): Promise<PaidTierRow[]> {
  if (noOrgs(scope)) return [];
  const byTier = new Map<string, PaidTierRow>();
  for (const { size, bucket } of await paidByMealSize(db, scope)) {
    const row = byTier.get(size.tier) ?? { tier: TIER_LABELS[size.tier] ?? size.tier, key: size.tier, payments: 0, paid: 0 };
    row.payments += bucket.payments;
    row.paid = round2(row.paid + bucket.net);
    byTier.set(size.tier, row);
  }
  return [...byTier.values()].sort((a, b) => b.paid - a.paid);
}

/** Meal tier x diet. A meal size belongs to one plan (the diet), so this is the same buckets as getPaidByTier, split by plan. */
export async function getPaidByTierAndDiet(db: Db, scope: AnalyticsScope): Promise<PaidTierDietRow[]> {
  if (noOrgs(scope)) return [];
  const cells = new Map<string, PaidTierDietRow>();
  for (const { size, bucket } of await paidByMealSize(db, scope)) {
    const id = `${size.tier}|${size.plan}`;
    const cell = cells.get(id) ?? { tier: TIER_LABELS[size.tier] ?? size.tier, tierKey: size.tier, diet: size.plan, paid: 0 };
    cell.paid = round2(cell.paid + bucket.net);
    cells.set(id, cell);
  }
  return [...cells.values()];
}
