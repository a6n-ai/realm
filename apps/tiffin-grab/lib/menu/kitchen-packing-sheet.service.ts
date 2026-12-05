// Daily Kitchen Packing Sheet: one delivery = one row. Columns are Item1…ItemN (not dish
// names). Each cell is worded by lib/menu/packing-requirement ("Dal - 8oz × 2", "5 Rotis"). Kitchen Summary still aggregates by dish + portion across the day.
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import {
  deliveries,
  deliveryCategorySwaps,
  dishCategories,
  dishes,
  mealSizeItems,
  mealSizes,
  orders,
  plans,
  users,
} from "@/db/schema";
import { coveredDates, occurrenceDates } from "@/lib/deliveries/schedule/coverage";
import { loadExtraDates, loadMovesIn } from "@/lib/deliveries/delivery-extras";
import { fulfillmentReadyOrder } from "@/lib/orders/fulfillment";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { readMealCounts } from "@/lib/menu/meal-picks.service";
import { forLabelFor, resolveTripDay, ROW_CONCURRENCY, swapsForDay, weekLoader } from "@/lib/menu/trip-meals";
import { createMealResolveCache } from "@/lib/menu/resolve-delivery-meal";
import {
  addDishPortion,
  countPackNaturalTotal,
  formatItemCell,
  splitContainers,
  type PackingItemLine,
} from "@/lib/menu/packing-requirement";
import { isCountCategory } from "@/lib/menu/format-tu";
import { portionForPick, portionsByCategory, slotTuAfterSwaps } from "@/lib/menu/pick-size";
import { addonItemsByOrder, addonPickIndexes } from "@/lib/menu/order-addon-items";
import { dishCategoriesService } from "@/lib/menu/dish-categories.service";
import { templateFor } from "@/lib/catalog/food-category-ref";
import { withConcurrency } from "@foundry/commons/util/concurrency";

export type KitchenPackingRow = {
  deliveryPublicId: string;
  deliveryDate: string;
  /** Eating day of this row; carried days get their own row on the trip's delivery date. */
  forDate: string;
  /** "For Tue" on trips carrying several eating days, "Extra · Oct 7" on a moved-in repeat tiffin, else null. */
  forLabel: string | null;
  customerName: string;
  phone: string | null;
  /** OptimoRoute driver name after a route pull; serial alone when name is missing. */
  routeDriver: string | null;
  routeStopNumber: number | null;
  orderId: string;
  planName: string;
  mealSizeName: string;
  /** Ordered packing lines — Excel Item1…ItemN cells. */
  items: string[];
};

export type KitchenSummaryLine = {
  dish: string;
  portion: string;
  totalQuantity: number;
};

export type KitchenPackingSheet = {
  dateIso: string;
  /** Item1…ItemN — count is max items on any order that day. */
  itemHeaders: string[];
  rows: KitchenPackingRow[];
  summary: KitchenSummaryLine[];
};

export async function getKitchenPackingSheet(dateIso: string, foodCategory = "tiffin"): Promise<KitchenPackingSheet> {
  const deliveryRows = await db
    .select({
      deliveryId: deliveries.id,
      deliveryPublicId: deliveries.publicId,
      deliveryDate: deliveries.deliveryDate,
      coversDates: deliveries.coversDates,
      orderId: orders.id,
      deploymentId: orders.deploymentId,
      fullName: orders.fullName,
      customerPhone: users.phone,
      routeDriverSerial: deliveries.routeDriverSerial,
      routeDriverName: deliveries.routeDriverName,
      routeStopNumber: deliveries.routeStopNumber,
      persons: orders.persons,
      ordering: orders.ordering,
      planId: orders.planId,
      mealSizeId: orders.mealSizeId,
      categoryCounts: orders.categoryCounts,
      planName: plans.name,
      mealSizeName: mealSizes.name,
    })
    .from(deliveries)
    .innerJoin(orders, eq(deliveries.orderId, orders.id))
    .innerJoin(plans, eq(orders.planId, plans.id))
    .innerJoin(mealSizes, eq(orders.mealSizeId, mealSizes.id))
    .leftJoin(users, eq(orders.userId, users.id))
    .where(
      and(
        eq(deliveries.deliveryDate, dateIso),
        eq(deliveries.status, "scheduled"),
        eq(plans.foodCategory, foodCategory),
        fulfillmentReadyOrder(),
      ),
    )
    .orderBy(asc(deliveries.id));

  if (deliveryRows.length === 0) {
    return { dateIso, itemHeaders: [], rows: [], summary: [] };
  }

  const categories = await dishCategoriesService.forFoodCategory(foodCategory);
  const categorySort = new Map(categories.map((c) => [c.key, c.sortOrder]));

  const loadWeek = weekLoader();
  const template = await templateFor(foodCategory);

  const [sizeItems, tuRows, swapRows] = await Promise.all([
    db
      .select({
        mealSizeId: mealSizeItems.mealSizeId,
        category: mealSizeItems.category,
        tuAmount: mealSizeItems.tuAmount,
        sortOrder: mealSizeItems.sortOrder,
      })
      .from(mealSizeItems)
      .where(inArray(mealSizeItems.mealSizeId, [...new Set(deliveryRows.map((r) => r.mealSizeId))])),
    db
      .select({
        key: dishCategories.key,
        tuUnitType: dishCategories.tuUnitType,
        tuUnitSize: dishCategories.tuUnitSize,
        tuUnitLabel: dishCategories.tuUnitLabel,
        selectable: dishCategories.selectable,
      })
      .from(dishCategories),
    db
      .select({
        deliveryId: deliveryCategorySwaps.deliveryId,
        forDate: deliveryCategorySwaps.forDate,
        fromCategory: deliveryCategorySwaps.fromCategory,
        toCategory: deliveryCategorySwaps.toCategory,
        qtyFrom: deliveryCategorySwaps.qtyFrom,
        qtyTo: deliveryCategorySwaps.qtyTo, fromRow: deliveryCategorySwaps.fromRow, receiveTu: deliveryCategorySwaps.receiveTu,
      })
      .from(deliveryCategorySwaps)
      .where(inArray(deliveryCategorySwaps.deliveryId, deliveryRows.map((r) => r.deliveryId)))
      .orderBy(asc(deliveryCategorySwaps.id)),
  ]);

  const tuByKey = new Map(
    tuRows.map((c) => [
      c.key,
      { tuUnitType: c.tuUnitType, tuUnitSize: Number(c.tuUnitSize), tuUnitLabel: c.tuUnitLabel, selectable: c.selectable },
    ]),
  );
  // The meal size's rows, then the order's add-on rows (extra sabzi, roti…) packed in every tiffin.
  const addonsByOrder = await addonItemsByOrder(deliveryRows.map((r) => r.orderId));
  const itemsFor = (r: { orderId: bigint; mealSizeId: bigint }) => [
    ...sizeItems.filter((i) => i.mealSizeId === r.mealSizeId),
    ...(addonsByOrder.get(r.orderId) ?? []),
  ];

  const dayDishTotals = new Map<string, Map<string, number>>();
  const rowAcc: {
    deliveryPublicId: string;
    forDate: string;
    forLabel: string | null;
    customerName: string;
    phone: string | null;
    routeDriver: string | null;
    routeStopNumber: number | null;
    orderId: string;
    planName: string;
    mealSizeName: string;
    items: string[];
  }[] = [];
  const identity = (row: (typeof deliveryRows)[number]) => ({
    deliveryPublicId: row.deliveryPublicId,
    customerName: (row.fullName ?? "").trim() || "Customer",
    phone: row.customerPhone ?? null,
    routeDriver: row.routeDriverName ?? row.routeDriverSerial ?? null,
    routeStopNumber: row.routeStopNumber ?? null,
    orderId: row.deploymentId,
    planName: row.planName,
    mealSizeName: row.mealSizeName,
  });

  const mealRows = deliveryRows.filter(isQuantityOrder);
  const meals = await readMealCounts(mealRows.map((r) => r.deliveryId));
  const dishNames = await namesOf([...meals.values()].flatMap((m) => m.meals.map((x) => x.dishId)));
  for (const row of mealRows) {
    const read = meals.get(row.deliveryId)!;
    const served = read.state === "no-menu" ? [] : read.meals;
    for (const m of served) addDishPortion(dayDishTotals, dishNames.get(m.dishId)!, "meal", m.chosen + m.auto);
    rowAcc.push({
      ...identity(row),
      forDate: dateIso,
      forLabel: null,
      items: read.state === "no-menu"
        ? [`${read.units} ${read.units === 1 ? "meal" : "meals"} (no menu)`]
        : served.map((m) => `${dishNames.get(m.dishId)} x${m.chosen + m.auto}${m.auto ? ` (${m.auto} auto)` : ""}`),
    });
  }

  const extrasById = await loadExtraDates(db, deliveryRows.map((r) => r.deliveryId));
  const movesInById = await loadMovesIn(db, deliveryRows.map((r) => r.deliveryId));
  const mealCache = createMealResolveCache(addonsByOrder);
  // Rows are independent and each resolves its meal with several queries; run them
  // side by side instead of ~2 queries × every tiffin back to back. Output is sorted below.
  await withConcurrency(deliveryRows.filter((r) => !isQuantityOrder(r)), async (row) => {
    const covered = coveredDates({ deliveryDate: row.deliveryDate, coversDates: row.coversDates });
    // A day a moved-in tiffin doubled up on repeats here — one pass per physical tiffin, not per date.
    const occurrences = occurrenceDates({ deliveryDate: row.deliveryDate, coversDates: row.coversDates }, extrasById.get(row.deliveryId));
    const seenByDate = new Map<string, number>();
    for (const forDate of occurrences) {
    // Second+ tiffin for the same eating day: name it so staff don't read it as a duplicate.
    const nth = seenByDate.get(forDate) ?? 0;
    seenByDate.set(forDate, nth + 1);
    const daySwaps = swapsForDay(swapRows, { id: row.deliveryId, deliveryDate: row.deliveryDate }, forDate);
    // Slot key → line. Selectable picks keep pickIndex so sabzi 12oz and 8oz stay separate.
    const lineBySlot = new Map<string, PackingItemLine>();
    const portions = portionsByCategory(
      itemsFor(row),
      tuByKey,
      daySwaps,
    );
    // Add-on rows (extra sabzi…) are marked so the packer sees what's extra in the tiffin.
    const addonPicks = addonPickIndexes(itemsFor(row), daySwaps, tuByKey);

    const week = await loadWeek(forDate, foodCategory, template);
    if (week) {
      for (let person = 1; person <= row.persons; person++) {
        const resolved = await resolveTripDay(
          { id: row.orderId, planId: row.planId, mealSizeId: row.mealSizeId, categoryCounts: row.categoryCounts },
          week,
          forDate,
          person,
          daySwaps,
          mealCache,
        );
        const ordered = resolved.toSorted(
          (a, b) => (categorySort.get(a.category) ?? 0) - (categorySort.get(b.category) ?? 0),
        );
        for (const cat of ordered) {
          if (cat.picks.length === 0) continue;
          const converter = tuByKey.get(cat.category);
          if (!isCountCategory(converter)) {
            cat.picks.forEach((pick, i) => {
              const pickIndex = i + 1;
              const portion = (portionForPick(portions, cat.category, pickIndex) ?? "").trim();
              if (!portion) return;
              const slotKey = `${cat.category}:${pickIndex}`;
              for (const container of splitContainers(portion)) {
                addOrBumpLine(
                  lineBySlot,
                  slotKey,
                  addonPicks.get(cat.category)?.has(pickIndex) ? `${pick.name} (add-on)` : pick.name,
                  container,
                  1,
                  (categorySort.get(cat.category) ?? 0) * 100 + pickIndex,
                );
                addDishPortion(dayDishTotals, pick.name, container, 1);
              }
            });
          } else {
            // Count (roti/rice): every slot's pieces summed into one total ("8 Rotis"); never × in the cell.
            const pick = cat.picks[0]!;
            const mealItems = itemsFor(row);
            const slots = slotTuAfterSwaps(mealItems, daySwaps, tuByKey).get(cat.category) ?? [];
            const slotKey = `${cat.category}:fixed`;
            const sort = (categorySort.get(cat.category) ?? 0) * 100;
            const countWord = (cat.label || cat.category).trim().toLowerCase() || "unit";
            if (converter) {
              // One total per dish for the box: the add-on roti slot folds into it ("3 Rotis", not "2" + "1").
              const natural = countPackNaturalTotal(slots, cat.quantity, converter, daySwaps.length === 0);
              if (natural > 0) {
                addOrBumpLine(lineBySlot, slotKey, pick.name, "1", natural, sort, "count-total", countWord);
                addDishPortion(dayDishTotals, pick.name, countWord, natural);
              }
            } else {
              const portion = (portionForPick(portions, cat.category, 1) ?? "").trim();
              if (!portion) continue;
              addOrBumpLine(lineBySlot, slotKey, pick.name, portion, 1, sort);
              addDishPortion(dayDishTotals, pick.name, portion, 1);
            }
          }
        }
      }
    }

    const lines = [...lineBySlot.values()].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
    rowAcc.push({
      ...identity(row),
      forDate,
      forLabel: forLabelFor(movesInById.get(row.deliveryId), covered, forDate, nth),
      items: lines.map((line) => formatItemCell(line)),
    });
    }
  }, ROW_CONCURRENCY);

  const maxItems = rowAcc.reduce((n, r) => Math.max(n, r.items.length), 0);
  const itemHeaders = Array.from({ length: maxItems }, (_, i) => `Item${i + 1}`);

  const rows: KitchenPackingRow[] = rowAcc
    .map((r) => ({
      deliveryPublicId: r.deliveryPublicId,
      deliveryDate: dateIso,
      forDate: r.forDate,
      forLabel: r.forLabel,
      customerName: r.customerName,
      phone: r.phone,
      routeDriver: r.routeDriver,
      routeStopNumber: r.routeStopNumber,
      orderId: r.orderId,
      planName: r.planName,
      mealSizeName: r.mealSizeName,
      items: r.items,
    }))
    .sort((a, b) => a.customerName.localeCompare(b.customerName) || a.forDate.localeCompare(b.forDate) || a.orderId.localeCompare(b.orderId));

  const summary: KitchenSummaryLine[] = [];
  for (const dish of [...dayDishTotals.keys()].sort((a, b) => a.localeCompare(b))) {
    const byPortion = dayDishTotals.get(dish)!;
    for (const [portion, totalQuantity] of [...byPortion.entries()].sort((a, b) =>
      a[0].localeCompare(b[0]),
    )) {
      summary.push({ dish, portion, totalQuantity });
    }
  }

  return { dateIso, itemHeaders, rows, summary };
}

async function namesOf(ids: bigint[]): Promise<Map<bigint, string>> {
  if (!ids.length) return new Map();
  const rows = await db.select({ id: dishes.id, name: dishes.name }).from(dishes).where(inArray(dishes.id, [...new Set(ids)]));
  return new Map(rows.map((d) => [d.id, d.name]));
}

function addOrBumpLine(
  into: Map<string, PackingItemLine>,
  slotKey: string,
  name: string,
  portion: string,
  qty: number,
  sort: number,
  packStyle?: PackingItemLine["packStyle"],
  countWord?: string,
): void {
  const same = (line: PackingItemLine) =>
    line.name === name && line.portion === portion && line.packStyle === packStyle && line.countWord === countWord;
  const hit = into.get(slotKey);
  if (hit && same(hit)) {
    hit.quantity += qty;
    return;
  }
  // Prefer merging any existing line with the same name+portion (persons stacking) before
  // creating a sibling — avoids duplicate Item columns for the same packing line.
  for (const line of into.values()) {
    if (same(line)) {
      line.quantity += qty;
      return;
    }
  }
  const next: PackingItemLine = {
    name,
    portion,
    quantity: qty,
    sort,
    ...(packStyle ? { packStyle } : {}),
    ...(countWord ? { countWord } : {}),
  };
  if (hit) {
    into.set(`${slotKey}:${into.size}`, { ...next, sort: sort + 0.01 });
    return;
  }
  into.set(slotKey, next);
}
