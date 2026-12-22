import { isCutoffPassed } from "@/lib/dates/cutoff";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import type { DropOffValue } from "@/lib/catalog/drop-off";
import type { CalendarMeals } from "@/lib/deliveries/customer-deliveries.service.d1";
import { cutoffMsFor, parseIsoDateUtc, zonedDateIso } from "@foundry/commons";
import { coveredDates, formatCoversLabel } from "@/lib/deliveries/schedule/coverage";

export type TripStatus = "upcoming" | "delivered" | "unconfirmed" | "paused" | "rescheduled" | "combined-into" | "locked" | "cutoff-passed" | "failed" | "holiday";
export type TripAction = "pick" | "swap" | "move" | "address";
export type Availability = { ok: boolean; why: string | null; sub: string };

type MealLike = { label: string; picks: { name: string }[]; quantity: number }[];

export type CalendarDayInput = {
  date: string;
  deliveryId?: string;
  status: "scheduled" | "paused" | "skipped" | "cancelled";
  locked: boolean;
  isMakeup: boolean;
  menuWeekId?: string | null;
  meal?: MealLike | null;
  options?: unknown[];
  units?: number;
  covers?: string[];
  extras?: string[];
  coversLabel?: string | null;
  combinedInto?: string | null;
  cutoffAt?: number;
  rescheduled?: boolean;
  /** Day this trip's tiffin moved to (make-up row), for the "Moved to" label. */
  movedTo?: string;
  /** Tiffins the customer moved onto this trip (null from = scheduled from the pool) and off it. */
  movesIn?: TiffinMove[];
  movesOut?: TiffinMove[];
  /** Every tiffin left this row: its date is free for a move again. */
  emptied?: boolean;
  /** This delivery's own address when re-addressed; null/absent = it follows the plan. */
  addressOverride?: { addressLine: string; postalCode: string } | null;
  /** This delivery's own drop-off when re-addressed; absent / no tag = it follows the plan. */
  dropOff?: DropOffValue;
  optimoCompletionStatus?: string | null;
  routePushed?: boolean;
  mealsByDate?: Record<string, MealLike | null | undefined>;
  appliedSwaps?: Record<string, { label: string }[]>;
  /** Staff's reason when this is a free tiffin; null for a paid one. */
  complimentaryNote?: string | null;
  /** A day paused through the day-set pause that went past cutoff and became a hold. It has no route stop. */
  lapsedPause?: boolean;
  /** Name of the holiday that closed this trip; null otherwise. */
  holidayName?: string | null;
  /** Dates of the ordinary deliveries the holiday added for it, earliest first. */
  holidayExtras?: string[];
  /** Dish counts on a meal plan's delivery. */
  meals?: CalendarMeals | null;
};

/** `units`: tiffins the moved day carried (the plan's persons); 1 when absent. */
export type TiffinMove = { from: string | null; to: string; units?: number };

export type PlanContext = {
  cutoffHour: number;
  timezone: string;
  lastDeliveryDate: string | null;
  /** The delivery date before lastDeliveryDate (liveDeliveryDates); the move window counts from it when the last trip is the one moving. */
  priorDeliveryDate?: string | null;
  /** App settings: days past the plan's last delivery a tiffin may be moved to, and most tiffins one delivery carries. buildPlanContext always sets them; unset means the app defaults. */
  moveWindowDays?: number;
  maxTiffinsPerTrip?: number;
  /** Mon-Fri only: weekend food rides Friday. */
  deliveryWeekdays: string[];
  /** Closed dates for this plan's organization (ISO date to holiday name); Move never offers them. */
  holidays?: Record<string, string>;
  /** Delivery days another live plan of this customer already has (date to "renewal" / "earlier plan"); Move never offers them. */
  otherPlanDays?: Record<string, string>;
  /** This plan's first delivery date; Move never offers dates before it. */
  startDate?: string;
  /** False: the meal has no weekend dish, so Move can't target Sat/Sun. */
  servesWeekends?: boolean;
  /** The meal size's allowed days (e.g. non-veg only, Tue/Thu veg-only); unset/null = every day. */
  mealDays?: DayOfWeek[] | null;
  /** Weekly limits of a meal plan; null or unset on a day plan. */
  quantity?: { weeklyUnits: number; maxWeeks: number | null } | null;
};

export type Unit = "tiffin" | "meal";
export const unitOf = (ctx: PlanContext | undefined): Unit => (ctx?.quantity ? "meal" : "tiffin");
/** Staff may still correct a meal delivery's counts after its cutoff, until it is delivered. */
export const staffCanEditMeals = (trip: Trip): boolean =>
  !!trip.meals && !!trip.deliveryId && (trip.status === "cutoff-passed" || trip.status === "unconfirmed") && trip.optimoCompletionStatus !== "success";
/** What a customer moves: a day plan's tiffin, a meal plan's whole delivery. */
const movable = (ctx: PlanContext) => (ctx.quantity ? "delivery" : "tiffin");

export type EatingDay = { date: string; dishSummary: string | null; swaps: string[]; locksWith: string | null };
export type Trip = {
  /** Owning plan (order publicId); empty only in single-plan legacy callers. */
  orderId: string;
  date: string;
  deliveryId: string | null;
  units: number;
  coversDates: string[];
  extraDates?: string[];
  coversLabel: string | null;
  eatingDays: EatingDay[];
  status: TripStatus;
  cutoffAt: number;
  mergedInto: string | null;
  isMakeup: boolean;
  rescheduled: boolean;
  /** Where a moved trip went: the eat day it was moved to, or the trip it combined into. */
  movedTo?: string | null;
  /** Tiffins moved onto this trip and off it (their old day reads "Moved to"). */
  movesIn?: TiffinMove[];
  movesOut?: TiffinMove[];
  /** This delivery's own address when re-addressed; null = it follows the plan's address. */
  addressOverride?: { addressLine: string; postalCode: string } | null;
  /** This delivery's own drop-off when re-addressed (no tag = none there); ignored otherwise. */
  dropOff?: DropOffValue;
  /** Status reported by OptimoRoute for this delivery: "success", "failed", etc. */
  optimoCompletionStatus?: string | null;
  /** The stop reached OptimoRoute; "On the way" is shown only then. */
  routePushed?: boolean;
  /** Staff's reason when this is a free tiffin; null for a paid one. */
  complimentaryNote?: string | null;
  lapsedPause?: boolean;
  holidayName?: string | null;
  holidayExtras?: string[];
  meals?: CalendarMeals | null;
};
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function humanDate(iso: string): string {
  const d = parseIsoDateUtc(iso);
  return `${DOW[d.getUTCDay()]}, ${MON[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export { cutoffNote, cutoffTime, weeklyCutoffLabel, type WeeklyCutoffView } from "./cutoff";

function summarize(meal: MealLike | null | undefined): string | null {
  const names = (meal ?? []).flatMap((c) => c.picks.map((p) => p.name));
  return names.length ? names.join(", ") : null;
}

export function buildTrips(days: CalendarDayInput[], now: number, plan: PlanContext, orderId = ""): Trip[] {
  return days
    .map((d): Trip => {
      const cutoffAt = d.cutoffAt ?? cutoffMsFor(d.date, plan.cutoffHour, plan.timezone);
      const past = d.locked || now >= cutoffAt;
      const covers = coveredDates({ deliveryDate: d.date, coversDates: d.covers ?? null });
      const rescheduled = !!d.rescheduled;
      let status: TripStatus;
      // Closed by a holiday: paused by the declare, or a hold tagged after the fact whose tiffin already
      // moved. A hold still carrying its tiffin stays "failed" so Move keeps working; holidayName labels it.
      if (d.holidayName && (d.status === "paused" || (d.status !== "scheduled" && (rescheduled || !!d.combinedInto)))) status = "holiday";
      else if (d.combinedInto) status = "combined-into";
      else if (d.status !== "scheduled" && rescheduled) status = "rescheduled";
      // A skipped row that wasn't moved away is a failed drop.
      else if (d.status === "skipped") status = "failed";
      else if (d.status === "cancelled" || (d.status !== "scheduled" && past)) status = "locked";
      else if (d.status === "paused") status = "paused";
      else if (d.optimoCompletionStatus === "success") status = "delivered";
      else if (d.optimoCompletionStatus === "failed") status = "failed";
      else if (!past) status = "upcoming";
      // Delivered only once OptimoRoute or an admin confirms it; until then it's awaiting confirmation.
      else status = zonedDateIso(now, plan.timezone) >= d.date ? "unconfirmed" : "cutoff-passed";
      const own = d.mealsByDate?.[d.date] ?? d.meal;
      return {
        orderId,
        date: d.date,
        deliveryId: d.deliveryId ?? null,
        addressOverride: d.addressOverride ?? null,
        dropOff: d.dropOff,
        optimoCompletionStatus: d.optimoCompletionStatus ?? null,
        routePushed: !!d.routePushed,
        units: d.units ?? 1,
        coversDates: covers,
        extraDates: d.extras ?? [],
        coversLabel: d.coversLabel ?? formatCoversLabel(covers),
        eatingDays: covers.map((c) => ({
          date: c,
          dishSummary: summarize(c === d.date ? own : d.mealsByDate?.[c]),
          swaps: (d.appliedSwaps?.[c] ?? []).map((s) => s.label),
          locksWith: c === d.date ? null : d.date,
        })),
        status,
        cutoffAt,
        mergedInto: d.combinedInto ?? null,
        isMakeup: d.isMakeup,
        rescheduled,
        movedTo: d.movedTo ?? d.combinedInto ?? null,
        movesIn: d.movesIn ?? [],
        movesOut: d.movesOut ?? [],
        complimentaryNote: d.complimentaryNote ?? null,
        lapsedPause: d.lapsedPause,
        holidayName: d.holidayName ?? null,
        holidayExtras: d.holidayExtras ?? [],
        meals: d.meals,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Paused, then its cutoff passed: stored as a hold (Move only), but the customer still reads it as Paused. */
export const isPastPause = (t: Pick<Trip, "status" | "lapsedPause">): boolean => t.status === "failed" && !!t.lapsedPause;

/**
 * A day put on hold after its cutoff may still go out: the label is printed and the stop may be
 * on the route. Its tiffin stays on that day until the day is over and the completion pull has
 * had its say (a driver success puts the day back to delivered). An OptimoRoute failure is
 * already reconciled.
 */
export function holdAwaitingReconcile(
  d: { cutoffAt: number; date: string; optimoCompletionStatus?: string | null; lapsedPause?: boolean },
  now: number,
  timezone: string,
): boolean {
  // A lapsed pause never had a stop on the route, so there is nothing to reconcile and Move is open.
  // Every other hold waits until its day is over.
  if (d.lapsedPause) return false;
  return d.optimoCompletionStatus !== "failed" && isCutoffPassed(d.cutoffAt, now) && d.date >= zonedDateIso(now, timezone);
}

const no = (why: string): Availability => ({ ok: false, why, sub: "" });
const yes = (sub: string): Availability => ({ ok: true, why: null, sub });

function moveAvailability(trip: Trip, now: number, plan: PlanContext, blocked: (delivered: string) => string): Availability {
  if (trip.status === "upcoming") return yes("Pick a new delivery day");
  if (trip.status === "failed" && holdAwaitingReconcile(trip, now, plan.timezone)) {
    if (trip.holidayName) return no(`Kitchen is closed: ${trip.holidayName}. This ${movable(plan)} can be moved after midnight, once ${humanDate(trip.date)}'s deliveries are reconciled.`);
    return no(`On hold. Release it to a new day after midnight, once ${humanDate(trip.date)}'s deliveries are reconciled.`);
  }
  if (trip.status === "failed") return yes(`Pick a new day for this ${movable(plan)}`);
  if (trip.status === "paused") return yes("Pick a new delivery day");
  if (trip.status === "rescheduled") return no("Already moved.");
  return no(blocked("Already delivered."));
}

export function actionAvailability(trip: Trip, now: number, plan: PlanContext): Record<TripAction, Availability> {
  const closed = "Changes closed";
  const s = trip.status;
  const into = trip.mergedInto ? humanDate(trip.mergedInto) : "";
  if (s === "holiday") {
    const closedDay = no(`Kitchen is closed${trip.holidayName ? `: ${trip.holidayName}` : ""}. This ${movable(plan)} goes on another day.`);
    return { pick: closedDay, swap: closedDay, move: closedDay, address: closedDay };
  }

  const blocked = (delivered: string): string =>
    s === "combined-into" ? `Combined into ${into}. Go to that trip.`
    : s === "delivered" ? delivered
    : s === "unconfirmed" && trip.routePushed ? `${closed}. This trip is on the way.`
    : `${closed}. This trip is being prepared.`;

  const editable = s === "upcoming";
  // A failed drop or a legacy paused day can't be edited in place; its tiffin moves to a new day.
  const notHere = s === "failed" || s === "paused" || s === "rescheduled";
  const pastPause = isPastPause(trip);
  const pick = editable ? yes("Open for changes")
    : s === "paused" ? no("Paused. Resume this day to choose meals, or move it to another day.")
    : pastPause ? no("Paused. Move it to another day to choose meals.")
    : notHere ? no("Not delivered. Move it to another day to choose meals.")
    : no(blocked(`Delivered. ${closed}.`));
  const swap = plan.quantity ? no("A meal plan has no swaps")
    : editable ? yes("Rice ↔ Roti, per eating day")
    : s === "paused" ? no("Paused. Resume this day to swap items, or move it to another day.")
    : pastPause ? no("Paused. Move it to another day to swap items.")
    : notHere ? no("Not delivered. Move it to another day to swap items.")
    : no(blocked(`Delivered. ${closed}.`));
  const move = moveAvailability(trip, now, plan, blocked);
  // Re-addressing is allowed on make-ups too (the one change they permit); never charged.
  const address: Availability = editable ? yes("Open for changes")
    : no(blocked(`Delivered. ${closed}.`));

  return { pick, swap, move, address };
}
