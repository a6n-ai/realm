import { ValidationError } from "@foundry/commons";
import { addDaysIso, isWeekendDay } from "@foundry/commons/util/dates";
import type { Db } from "@/db/d1/client";
import { subscriptionDeliveryDates } from "@/lib/deliveries/schedule/delivery-dates";
import { orderDeliveryDays, planDeliveryDays, planWeek, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { tripCoverage } from "@/lib/deliveries/schedule/coverage";
import { isQuantityOrder, plannedMealDeliveries } from "@/lib/orders/ordering";
import { withOrderLock } from "@/lib/orders/order-lock.d1";
import { isWeeklyOption } from "@/lib/schedule/weekly";
import { cutoffAtFor } from "@/lib/settings/cutoff-hour";
import { trialDeliveryDates } from "@/lib/trial/schedule";
import { Calendar, type OrderRow } from "./calendar";
import type { CalendarDeps } from "./deps";

type Row = { deliveryDate: string; tiffinUnits: number; coversDates?: string[] };
type Freq = Awaited<ReturnType<CalendarDeps["freq"]>>;

/** The delivery rows an order's plan asks for. Pure: no reads, no writes. tiffinCount was priced at checkout; this only distributes it. */
export function plannedDeliveryRows(order: OrderRow, freq: Freq): Row[] {
  const rows: Row[] = [];
  const checkTotal = (noun: string) => {
    const total = rows.reduce((n, r) => n + r.tiffinUnits, 0);
    if (total !== order.tiffinCount) throw new ValidationError(`Delivery plan carries ${total} ${noun} but the order is priced for ${order.tiffinCount}`);
  };

  if (isQuantityOrder(order)) {
    // Tested before the three day shapes: a meal order has no eating days and persons is 1.
    const weekdays = orderDeliveryDays({ frequencyKey: freq.key, weekdays: freq.weekdays, includeSaturday: false, includeSunday: false });
    const split = order.unitsPerDelivery ?? [];
    const trial = order.trialLength != null;
    if (split.length !== (trial ? 1 : weekdays.length)) throw new ValidationError("The meal split doesn't match the delivery days");
    for (const d of plannedMealDeliveries({ startDate: order.startDate, durationWeeks: order.durationWeeks, unitsPerDelivery: split, trial }, weekdays)) rows.push({ deliveryDate: d.date, tiffinUnits: d.units });
    checkTotal("meals");
  } else if (order.trialLength != null) {
    for (const date of trialDeliveryDates(order.startDate, order.trialLength, (order.trialWeekdays ?? []) as never)) rows.push({ deliveryDate: date, tiffinUnits: order.persons });
    checkTotal("tiffins");
  } else if (order.eatingDays?.length) {
    // Delivery days come from the frequency row alone; eating days (weekends included) ride the nearest earlier delivery,
    // so a trip's tiffinUnits is its carried days.
    const week = planWeek(orderDeliveryDays({ frequencyKey: freq.key, weekdays: freq.weekdays, includeSaturday: false, includeSunday: false }), order.eatingDays as DayOfWeek[]);
    if (!week) throw new ValidationError("An eating day falls before the first delivery day of this frequency");
    const unitsByDay = new Map(week.map((t) => [t.day, t.units]));
    const carriedByDay = new Map(week.map((t) => [t.day, t.days]));
    for (const d of subscriptionDeliveryDates({ startDate: order.startDate, durationWeeks: order.durationWeeks, deliveryDays: week.map((t) => t.day) })) {
      rows.push({ deliveryDate: d.dateIso, tiffinUnits: unitsByDay.get(d.dayOfWeek)! * order.persons, coversDates: tripCoverage(d.dateIso, d.dayOfWeek, carriedByDay.get(d.dayOfWeek)!) });
    }
    checkTotal("tiffins");
  } else {
    const deliveryDays = planDeliveryDays(order as never, { key: freq.key, weekdays: freq.weekdays });
    // The weekday list and freq.daysPerWeek are edited separately; refuse rows that contradict the price.
    const baseDays = deliveryDays.filter((d) => !isWeekendDay(d)).length;
    if (!isWeeklyOption(freq) && baseDays !== freq.daysPerWeek) {
      throw new ValidationError(`Frequency "${freq.key}" declares ${freq.daysPerWeek} days/week but resolves to ${baseDays}`);
    }
    const byDate = new Map<string, Row>();
    for (const d of subscriptionDeliveryDates({ startDate: order.startDate, durationWeeks: order.durationWeeks, deliveryDays })) {
      if (isWeekendDay(d.dayOfWeek)) {
        const friday = byDate.get(addDaysIso(d.dateIso, d.dayOfWeek === "sat" ? -1 : -2));
        if (friday) { friday.tiffinUnits += order.persons; continue; }
        // Shouldn't happen (Friday is always a base day): don't drop a real customer's tiffin, give the weekend day its own row.
      }
      const row: Row = { deliveryDate: d.dateIso, tiffinUnits: order.persons };
      rows.push(row);
      byDate.set(d.dateIso, row);
    }
  }
  return rows;
}

/**
 * Stages an order's delivery rows (and the dish picks chosen at checkout) on `cal` without committing, so a caller can ride them in the same
 * atomic batch as its own writes. Returns the rows staged; 0 (nothing staged) when the calendar already has rows.
 */
export async function stageDeliveries(cal: Calendar, deps: CalendarDeps): Promise<number> {
  if (cal.deliveries.size) return 0;
  const order = cal.order;
  const freq = await deps.freq(order);
  if (!freq) throw new ValidationError("Delivery frequency not found");
  const rows = plannedDeliveryRows(order, freq);
  const settings = await deps.settings(order);
  const created = rows.map((r) => cal.insert({ deliveryDate: r.deliveryDate, status: "scheduled", cutoffAt: cutoffAtFor(r.deliveryDate, settings), tiffinUnits: r.tiffinUnits, coversDates: r.coversDates ?? null }));

  const draft = isQuantityOrder(order) ? order.draftDishPicks : null;
  if (draft?.length) {
    const env = await deps.moveEnv(order);
    const sorted = [...created].sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
    for (const [index, delivery] of sorted.entries()) {
      const mine = draft.filter((x) => x.delivery === index);
      if (!mine.length) continue;
      const listed = (await env.listedDishes(delivery.deliveryDate)) ?? [];
      // One row per dish: a dish listed twice is added up, since a duplicate row would roll back the activation.
      const wanted = new Map<string, number>();
      let room = delivery.tiffinUnits;
      for (const p of mine) {
        if (!listed.includes(p.dishId)) continue;
        const quantity = Math.min(room, Math.max(0, Math.trunc(p.quantity) || 0));
        if (!quantity) continue;
        room -= quantity;
        wanted.set(p.dishId, (wanted.get(p.dishId) ?? 0) + quantity);
      }
      for (const [dishId, quantity] of wanted) cal.insertPick(delivery.id, { dishId, quantity, copiedQuantity: 0, organizationId: delivery.organizationId });
    }
    cal.clearDraftPicks();
  }
  return rows.length;
}

/**
 * Writes an order's delivery rows (and the dish picks chosen at checkout) in one atomic commit. Idempotent: an order that already has rows
 * gets nothing, and two racing calls write once (the commit guard sees the other's rows).
 */
export async function materializeDeliveries(db: Db, orderId: string, deps: CalendarDeps, now = Date.now()): Promise<number> {
  return withOrderLock(orderId, async (still) => {
    const cal = await Calendar.load(db, orderId, now);
    if (!cal) throw new ValidationError("Order not found");
    // A cancel that landed between an activation's flip and this call has already voided the plan: scheduling now would write rows for a dead order. The lock makes this read final.
    if (cal.order.status === "cancelled" || cal.order.status === "completed") return 0;
    const n = await stageDeliveries(cal, deps);
    await cal.commit(still);
    return n;
  });
}
