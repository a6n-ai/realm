// D1 sibling of kitchen-packing-sheet.service.ts: one delivery = one row (or one per carried eating day).
import { withConcurrency } from "@foundry/commons/util/concurrency";
import { asc, eq, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { PlanType } from "@/db/schema/enums";
import type { CalendarDeps } from "@/lib/deliveries/calendar/deps";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { loadDayDeliveries, type DayDeliveryRow } from "@/lib/deliveries/day-deliveries.d1";
import { loadExtraDates, loadMovesIn } from "@/lib/deliveries/delivery-extras.d1";
import { coveredDates, occurrenceDates } from "@/lib/deliveries/schedule/coverage";
import { forFoodCategory } from "@/lib/menu/dish-categories.d1";
import { isCountCategory } from "@/lib/menu/format-tu";
import { dishNames, readMealCounts } from "@/lib/menu/meal-picks.service.d1";
import { loadMealSizeItems } from "@/lib/menu/meal-size-items.d1";
import { addonItemsByOrder, addonPickIndexes } from "@/lib/menu/order-addon-items.d1";
import {
  addDishPortion,
  countPackNaturalTotal,
  formatItemCell,
  splitContainers,
  type PackingItemLine,
} from "@/lib/menu/packing-requirement";
import { portionForPick, portionsByCategory, slotTuAfterSwaps } from "@/lib/menu/pick-size";
import { createMealResolveCache } from "@/lib/menu/resolve-delivery-meal.d1";
import { forLabelFor, resolveTripDay, ROW_CONCURRENCY, swapsForDay, weekLoader } from "@/lib/menu/trip-meals.d1";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { noVisibleOrgs, type Visible } from "@/lib/tenant/org-scope.d1";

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

async function templateFor(db: Db, key: string): Promise<PlanType> {
  const [row] = await db.select({ template: s.foodCategories.template }).from(s.foodCategories).where(eq(s.foodCategories.key, key)).limit(1);
  return row?.template ?? (key === "healthy" ? "healthy" : "tiffin");
}

export async function getKitchenPackingSheet(
  db: Db,
  dateIso: string,
  visible: Visible,
  foodCategory = "tiffin",
  deps: CalendarDeps = d1CalendarDeps(db),
  now = Date.now(),
): Promise<KitchenPackingSheet> {
  if (noVisibleOrgs(visible)) {
    return { dateIso, itemHeaders: [], rows: [], summary: [] };
  }

  const deliveryRows = (await loadDayDeliveries(db, dateIso, visible)).filter((r) => r.foodCategory === foodCategory);
  if (deliveryRows.length === 0) {
    return { dateIso, itemHeaders: [], rows: [], summary: [] };
  }

  const categories = await forFoodCategory(db, foodCategory);
  const categorySort = new Map(categories.map((c) => [c.key, c.sortOrder]));

  const loadWeek = weekLoader(db);
  const template = await templateFor(db, foodCategory);
  const deliveryIds = deliveryRows.map((r) => r.delivery.id);

  const [sizeItems, tuRows, swapRows] = await Promise.all([
    loadMealSizeItems(db, [...new Set(deliveryRows.map((r) => r.order.mealSizeId))]),
    db
      .select({
        key: s.dishCategories.key,
        tuUnitType: s.dishCategories.tuUnitType,
        tuUnitSize: s.dishCategories.tuUnitSize,
        tuUnitLabel: s.dishCategories.tuUnitLabel,
        selectable: s.dishCategories.selectable,
      })
      .from(s.dishCategories),
    db
      .select({
        deliveryId: s.deliveryCategorySwaps.deliveryId,
        forDate: s.deliveryCategorySwaps.forDate,
        fromCategory: s.deliveryCategorySwaps.fromCategory,
        toCategory: s.deliveryCategorySwaps.toCategory,
        qtyFrom: s.deliveryCategorySwaps.qtyFrom,
        qtyTo: s.deliveryCategorySwaps.qtyTo,
        fromRow: s.deliveryCategorySwaps.fromRow,
        receiveTu: s.deliveryCategorySwaps.receiveTu,
      })
      .from(s.deliveryCategorySwaps)
      .where(sql`${s.deliveryCategorySwaps.deliveryId} in (select value from json_each(${JSON.stringify(deliveryIds)}))`)
      .orderBy(asc(s.deliveryCategorySwaps.createdAt), sql`rowid`),
  ]);

  const tuByKey = new Map(
    tuRows.map((c) => [
      c.key,
      { tuUnitType: c.tuUnitType, tuUnitSize: Number(c.tuUnitSize), tuUnitLabel: c.tuUnitLabel, selectable: c.selectable },
    ]),
  );
  // The meal size's rows, then the order's add-on rows (extra sabzi, roti…) packed in every tiffin.
  const addonsByOrder = await addonItemsByOrder(db, deliveryRows.map((r) => r.order.id));
  const itemsFor = (r: DayDeliveryRow) => [
    ...sizeItems.filter((i) => i.mealSizeId === r.order.mealSizeId),
    ...(addonsByOrder.get(r.order.id) ?? []),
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

  const identity = (row: DayDeliveryRow) => ({
    deliveryPublicId: row.delivery.id,
    customerName: (row.order.fullName ?? "").trim() || "Customer",
    phone: row.customerPhone ?? null,
    routeDriver: row.delivery.routeDriverName ?? row.delivery.routeDriverSerial ?? null,
    routeStopNumber: row.delivery.routeStopNumber ?? null,
    orderId: row.order.deploymentId,
    planName: row.planName,
    mealSizeName: row.mealSizeName,
  });

  const mealRows = deliveryRows.filter((r) => isQuantityOrder(r.order));
  if (mealRows.length > 0) {
    const meals = await readMealCounts(db, deps, { kind: "staff", userId: "", visible, canWrite: false }, mealRows.map((r) => r.delivery.id), now);
    const names = await dishNames(db, [...meals.values()].flatMap((m) => m.meals.map((x) => x.dishId)));
    for (const row of mealRows) {
      const read = meals.get(row.delivery.id)!;
      const served = read.state === "no-menu" ? [] : read.meals;
      for (const m of served) addDishPortion(dayDishTotals, names.get(m.dishId)!, "meal", m.chosen + m.auto);
      rowAcc.push({
        ...identity(row),
        forDate: dateIso,
        forLabel: null,
        items:
          read.state === "no-menu"
            ? [`${read.units} ${read.units === 1 ? "meal" : "meals"} (no menu)`]
            : served.map((m) => `${names.get(m.dishId)} x${m.chosen + m.auto}${m.auto ? ` (${m.auto} auto)` : ""}`),
      });
    }
  }

  const extrasById = await loadExtraDates(db, deliveryIds);
  const movesInById = await loadMovesIn(db, deliveryIds);
  const mealCache = createMealResolveCache(db, addonsByOrder);

  await withConcurrency(deliveryRows.filter((r) => !isQuantityOrder(r.order)), async (row) => {
    const { delivery, order } = row;
    const covered = coveredDates({ deliveryDate: delivery.deliveryDate, coversDates: delivery.coversDates });
    const occurrences = occurrenceDates({ deliveryDate: delivery.deliveryDate, coversDates: delivery.coversDates }, extrasById.get(delivery.id));
    const seenByDate = new Map<string, number>();

    for (const forDate of occurrences) {
      const nth = seenByDate.get(forDate) ?? 0;
      seenByDate.set(forDate, nth + 1);
      const daySwaps = swapsForDay(swapRows, { id: delivery.id, deliveryDate: delivery.deliveryDate }, forDate);
      const lineBySlot = new Map<string, PackingItemLine>();
      const portions = portionsByCategory(itemsFor(row), tuByKey, daySwaps);
      const addonPicks = addonPickIndexes(itemsFor(row), daySwaps, tuByKey);

      const week = await loadWeek(forDate, foodCategory, template);
      if (week) {
        for (let person = 1; person <= order.persons; person++) {
          const resolved = await resolveTripDay(
            db,
            { id: order.id, planId: order.planId, mealSizeId: order.mealSizeId, categoryCounts: order.categoryCounts },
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
              const pick = cat.picks[0]!;
              const mealItems = itemsFor(row);
              const slots = slotTuAfterSwaps(mealItems, daySwaps, tuByKey).get(cat.category) ?? [];
              const slotKey = `${cat.category}:fixed`;
              const sort = (categorySort.get(cat.category) ?? 0) * 100;
              const countWord = (cat.label || cat.category).trim().toLowerCase() || "unit";
              if (converter) {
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
        forLabel: forLabelFor(movesInById.get(delivery.id), covered, forDate, nth),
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
    for (const [portion, totalQuantity] of [...byPortion.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      summary.push({ dish, portion, totalQuantity });
    }
  }

  return { dateIso, itemHeaders, rows, summary };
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
