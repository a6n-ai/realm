import { withConcurrency } from "@foundry/commons/util/concurrency";
import { asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { PlanType } from "@/db/schema/enums";
import type { CalendarDeps } from "@/lib/deliveries/calendar/deps";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { loadDayDeliveries, STATUS_DAY_STATUSES, toStatusRows, type DayDeliveryRow, type DayDeliveryStatusRow } from "@/lib/deliveries/day-deliveries.d1";
import { loadExtraDates, loadMovesIn } from "@/lib/deliveries/delivery-extras.d1";
import { effectiveAddress } from "@/lib/deliveries/row-state.d1";
import { coveredDates, occurrenceDates } from "@/lib/deliveries/schedule/coverage";
import { chunks } from "@/lib/menu/batch.d1";
import {
  countBy,
  routeGroupOf,
  routeTotals,
  sortForPrinting,
  type DailyLabelSheet,
  type DeliveryLabel,
  type KitchenCount,
  type LabelLine,
} from "@/lib/menu/daily-labels.pure";
import { isCountCategory } from "@/lib/menu/format-tu";
import { readMealCounts } from "@/lib/menu/meal-picks.service.d1";
import { loadMealSizeItems } from "@/lib/menu/meal-size-items.d1";
import { getReleasedWeek } from "@/lib/menu/menu.d1";
import { addonItemsByOrder, addonPickIndexes } from "@/lib/menu/order-addon-items.d1";
import { packLines } from "@/lib/menu/packing-requirement";
import { portionForPick, portionsByCategory } from "@/lib/menu/pick-size";
import { createMealResolveCache } from "@/lib/menu/resolve-delivery-meal.d1";
import { forLabelFor, resolveTripDay, ROW_CONCURRENCY, swapsForDay, weekLoader } from "@/lib/menu/trip-meals.d1";
import { weekStartFor } from "@/lib/menu/week";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { noVisibleOrgs, type Visible } from "@/lib/tenant/org-scope.d1";

export {
  countBy,
  routeGroupOf,
  routeTotals,
  sortForPrinting,
  type DailyLabelSheet,
  type DeliveryLabel,
  type KitchenCount,
  type LabelLine,
} from "@/lib/menu/daily-labels.pure";

const EMPTY = (date: string, weekStart: string): DailyLabelSheet => ({
  date,
  weekStart,
  menuWeekPublicId: null,
  labels: [],
  counts: [],
  byRoute: [],
  missingMenu: [],
});

async function templateFor(db: Db, key: string): Promise<PlanType> {
  const [row] = await db.select({ template: s.foodCategories.template }).from(s.foodCategories).where(eq(s.foodCategories.key, key)).limit(1);
  return row?.template ?? (key === "healthy" ? "healthy" : "tiffin");
}

/** Rows whose own category has a released week for a day they are eaten on (a Sunday drop is eaten in the next week); a Health row never waits on the Indian week. */
async function releasedRows<T extends Pick<DayDeliveryRow, "planType" | "foodCategory" | "delivery">>(db: Db, rows: T[]) {
  const loadWeek = weekLoader(db);
  const released = await Promise.all(rows.map(async (r) => (await Promise.all(coveredDates(r.delivery).map((d) => loadWeek(d, r.foodCategory, r.planType)))).some(Boolean)));
  return rows.filter((_, i) => released[i]);
}

/** Overview card: labels counted the way `dailyLabelSheet` prints them, without resolving any dishes. */
export async function dayServiceSummary(
  db: Db,
  dateIso: string,
  visible: Visible,
  now = Date.now(),
): Promise<{ rows: DayDeliveryStatusRow[]; labelsByMealSize: Map<string, number>; labelsByCategory: Map<string, Map<string, number>> }> {
  if (noVisibleOrgs(visible)) {
    return { rows: [], labelsByMealSize: new Map(), labelsByCategory: new Map() };
  }
  const rows = await loadDayDeliveries(db, dateIso, visible, STATUS_DAY_STATUSES);
  const labelsByMealSize = new Map<string, number>();
  const labelsByCategory = new Map<string, Map<string, number>>();
  const scheduled = await releasedRows(db, rows.filter((r) => r.delivery.status === "scheduled"));
  if (scheduled.length) {
    const extrasById = await loadExtraDates(db, scheduled.map((r) => r.delivery.id));
    for (const { delivery, order, mealSizeName, foodCategory } of scheduled) {
      const labels = isQuantityOrder(order) ? delivery.tiffinUnits : occurrenceDates(delivery, extrasById.get(delivery.id)).length * order.persons;
      labelsByMealSize.set(mealSizeName, (labelsByMealSize.get(mealSizeName) ?? 0) + labels);
      const own = labelsByCategory.get(foodCategory) ?? new Map<string, number>();
      own.set(mealSizeName, (own.get(mealSizeName) ?? 0) + labels);
      labelsByCategory.set(foodCategory, own);
    }
  }
  return { rows: toStatusRows(rows, now), labelsByMealSize, labelsByCategory };
}

/** One category's sheet: its rows only, with the week taken from the category's template. */
export async function dailyLabelSheet(
  db: Db,
  dateIso: string,
  visible: Visible,
  foodCategory = "tiffin",
  deps: CalendarDeps = d1CalendarDeps(db),
  now = Date.now(),
): Promise<DailyLabelSheet> {
  const template = await templateFor(db, foodCategory);
  const weekStart = weekStartFor(dateIso, template);
  if (noVisibleOrgs(visible)) return EMPTY(dateIso, weekStart);

  const loadWeek = weekLoader(db);
  const week = await getReleasedWeek(db, weekStart, foodCategory);
  const own = (await loadDayDeliveries(db, dateIso, visible)).filter((r) => r.foodCategory === foodCategory);
  const mealRows = own.filter((r) => isQuantityOrder(r.order));
  const rows = await releasedRows(db, own.filter((r) => !isQuantityOrder(r.order)));

  if (!rows.length && !mealRows.length) return { ...EMPTY(dateIso, weekStart), menuWeekPublicId: week?.publicId ?? null };

  const [zones, sizeItems, categories] = await Promise.all([
    db.select({ id: s.deliveryZones.id, name: s.deliveryZones.name }).from(s.deliveryZones),
    loadMealSizeItems(db, [...new Set(rows.map((r) => r.order.mealSizeId))]),
    db
      .select({
        key: s.dishCategories.key,
        tuUnitType: s.dishCategories.tuUnitType,
        tuUnitSize: s.dishCategories.tuUnitSize,
        tuUnitLabel: s.dishCategories.tuUnitLabel,
        selectable: s.dishCategories.selectable,
        label: s.dishCategories.label,
      })
      .from(s.dishCategories),
  ]);
  const dishHome = await dishCategoryByDish(db, categories);

  const deliveryIds = rows.map((r) => r.delivery.id);
  const swapRows =
    deliveryIds.length === 0
      ? []
      : await db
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
          .orderBy(asc(s.deliveryCategorySwaps.createdAt), sql`rowid`);

  const zoneName = new Map(zones.map((z) => [z.id, z.name]));
  const categoriesByKey = new Map(
    categories.map((c) => [c.key, { tuUnitType: c.tuUnitType, tuUnitSize: Number(c.tuUnitSize), tuUnitLabel: c.tuUnitLabel, selectable: c.selectable }]),
  );
  const addonsByOrder = await addonItemsByOrder(db, rows.map((r) => r.order.id));
  const itemsFor = (r: DayDeliveryRow) => [
    ...sizeItems.filter((i) => i.mealSizeId === r.order.mealSizeId),
    ...(addonsByOrder.get(r.order.id) ?? []),
  ];
  const portionsFor = (r: DayDeliveryRow, date: string) =>
    portionsByCategory(itemsFor(r), categoriesByKey, swapsForDay(swapRows, r.delivery, date));

  const extrasById = await loadExtraDates(db, deliveryIds);
  const movesInById = await loadMovesIn(db, deliveryIds);
  const mealCache = createMealResolveCache(db, addonsByOrder);
  const whoAndWhere = (row: DayDeliveryRow) => {
    const { delivery, order } = row;
    const address = effectiveAddress(delivery, order);
    return {
      deliveryPublicId: delivery.id,
      orderPublicId: order.id,
      deploymentId: order.deploymentId,
      customerName: address.fullName,
      phone: row.customerPhone ?? null,
      addressUnit: address.addressUnit,
      addressLine: address.addressLine,
      city: address.city,
      postalCode: address.postalCode,
      zoneName: address.zoneId != null ? zoneName.get(address.zoneId) ?? null : null,
      routeDriver: delivery.routeDriverName ?? delivery.routeDriverSerial ?? null,
      routeStop: delivery.routeStopNumber,
      planName: row.planName,
      mealSizeName: row.mealSizeName,
      deliveryNotes: row.driverNote,
    };
  };
  const meals = await mealLabels(db, deps, visible, mealRows, categories, now);
  const labels: DeliveryLabel[] = meals.perDelivery.flatMap(({ row, lines }) =>
    lines.map(({ line, auto }, i) => ({
      ...whoAndWhere(row),
      personIndex: 1,
      persons: 1,
      forDate: dateIso,
      forLabel: `Meal ${i + 1}/${lines.length}${auto ? " · auto" : ""}`,
      lines: [line],
      mealIndex: i + 1,
      auto,
    })),
  );

  await withConcurrency(rows, async (row) => {
    const { delivery, order } = row;
    const covered = coveredDates(delivery);
    const occurrences = occurrenceDates(delivery, extrasById.get(delivery.id));
    const seenByDate = new Map<string, number>();
    for (const forDate of occurrences) {
      const nth = seenByDate.get(forDate) ?? 0;
      seenByDate.set(forDate, nth + 1);
      for (let person = 1; person <= order.persons; person++) {
        const dayWeek = forDate === dateIso && row.foodCategory === foodCategory && week ? week : await loadWeek(forDate, row.foodCategory, row.planType);
        const portions = portionsFor(row, forDate);
        const resolved = dayWeek
          ? await resolveTripDay(db, order, dayWeek, forDate, person, swapsForDay(swapRows, delivery, forDate), mealCache)
          : [];
        const lines: LabelLine[] = [];
        const addonPicks = addonPickIndexes(itemsFor(row), swapsForDay(swapRows, delivery, forDate), categoriesByKey);
        for (const category of resolved) {
          category.picks.forEach((pick, i) => {
            lines.push({
              category: category.category,
              categoryLabel: category.label,
              dish: pick.name,
              dishCategory: dishHome.get(pick.dishId)?.key === category.category ? undefined : dishHome.get(pick.dishId),
              addon: addonPicks.get(category.category)?.has(i + 1) || undefined,
              portion: portionForPick(portions, category.category, i + 1),
              defaulted: pick.isDefaulted,
              count: isCountCategory(categoriesByKey.get(category.category)) || undefined,
            });
          });
        }

        labels.push({
          ...whoAndWhere(row),
          personIndex: person,
          persons: order.persons,
          forDate,
          forLabel: forLabelFor(movesInById.get(delivery.id), covered, forDate, nth),
          lines: packLines(lines),
        });
      }
    }
  }, ROW_CONCURRENCY);

  return {
    date: dateIso,
    weekStart,
    menuWeekPublicId: week?.publicId ?? null,
    labels: sortForPrinting(labels),
    counts: countBy(labels),
    byRoute: routeTotals(labels),
    missingMenu: meals.missing.map((row) => ({ deliveryPublicId: row.delivery.id, customerName: effectiveAddress(row.delivery, row.order).fullName })),
  };
}

/** A meal plan's lines per delivery, one per meal in menu order: a dish's chosen meals first, then its automatic ones. */
async function mealLabels(
  db: Db,
  deps: CalendarDeps,
  visible: Visible,
  rows: DayDeliveryRow[],
  categories: { key: string; label: string }[],
  now: number,
) {
  if (rows.length === 0) return { perDelivery: [] as { row: DayDeliveryRow; lines: { line: LabelLine; auto: boolean }[] }[], missing: [] as DayDeliveryRow[] };
  const counts = await readMealCounts(db, deps, { kind: "staff", userId: "", visible, canWrite: false }, rows.map((r) => r.delivery.id), now);
  const ids = [...new Set([...counts.values()].flatMap((c) => c.meals.map((m) => m.dishId)))];
  const found = (await Promise.all(chunks(ids).map((c) => db.select({ id: s.dishes.id, name: s.dishes.name, category: s.dishes.category }).from(s.dishes).where(inArray(s.dishes.id, c))))).flat();
  const dishById = new Map(found.map((d) => [d.id, d]));
  const labelOf = new Map(categories.map((c) => [c.key, c.label]));
  const lineFor = (dishId: string): LabelLine => {
    const dish = dishById.get(dishId)!;
    const category = dish.category ?? "";
    return { category, categoryLabel: labelOf.get(category) ?? category, dish: dish.name, portion: null, defaulted: false };
  };
  const perDelivery: { row: DayDeliveryRow; lines: { line: LabelLine; auto: boolean }[] }[] = [];
  const missing: DayDeliveryRow[] = [];
  for (const row of rows) {
    const read = counts.get(row.delivery.id)!;
    if (read.state === "no-menu") {
      missing.push(row);
      continue;
    }
    perDelivery.push({
      row,
      lines: read.meals.flatMap((m) => Array.from({ length: m.chosen + m.auto }, (_, i) => ({ line: lineFor(m.dishId), auto: i >= m.chosen }))),
    });
  }
  return { perDelivery, missing };
}

/** dish id -> its own category (key + label); dishes with no category are left out. */
async function dishCategoryByDish(db: Db, categories: { key: string; label: string }[]) {
  const labelOf = new Map(categories.map((c) => [c.key, c.label]));
  const rows = await db.select({ id: s.dishes.id, category: s.dishes.category }).from(s.dishes).where(isNotNull(s.dishes.category));
  const out = new Map<string, { key: string; label: string }>();
  for (const r of rows) {
    const label = labelOf.get(r.category!);
    if (label) out.set(r.id, { key: r.category!, label });
  }
  return out;
}
