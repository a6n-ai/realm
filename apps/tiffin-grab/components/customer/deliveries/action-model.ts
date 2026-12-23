import { actionAvailability, type Availability, type PlanContext, type Trip, type TripAction } from "@/lib/deliveries/view";

export const RESUME_DAY_LABEL = "Resume this day";
export const RESUME_ALL_LABEL = "Resume all";
export const PAUSE_OR_RESUME_LABEL = "Pause or resume days";

export const PAUSE_DAY_LABEL = "Pause this day";

export const ACTION_LABEL: Record<TripAction, string> = {
  pick: "Edit meal",
  swap: "Swap items",
  move: "Move to another day",
  address: "Change address",
};

const CLOSED = new Set<Trip["status"]>(["delivered", "unconfirmed", "cutoff-passed", "locked", "combined-into", "rescheduled", "holiday"]);

/** Pick needs a resolved menu, so an unreleased week disables it. */
const MENU_NOT_RELEASED: Availability = { ok: false, why: "Menu not released yet.", sub: "" };

/** Swap lives in Edit meal, so `canSwap` is ignored here. `locked` (payment unconfirmed): no actions. */
export function actionModel(trip: Trip, now: number, ctx: PlanContext, opts: { canSwap?: boolean; menuOut?: boolean; locked?: boolean; isDeliveryDay?: boolean; movedTo?: string; trial?: boolean } = {}) {
  const av = actionAvailability(trip, now, ctx);
  const moveOnly = trip.status === "failed" || trip.status === "paused";
  // The delivery day never moves, so a moved-away eating day can only edit its truck's address.
  const movedAway = !!opts.movedTo;
  const closed = CLOSED.has(trip.status);
  const pickAv: Availability = opts.menuOut && !closed ? MENU_NOT_RELEASED : av.pick;
  const showAddress = opts.isDeliveryDay !== false;
  const keys: TripAction[] = closed || opts.locked ? []
    : movedAway ? (showAddress ? ["address"] : [])
    : moveOnly ? (opts.trial ? [] : ["move"])
    : opts.trial ? ["pick", ...(showAddress ? (["address"] as const) : [])]
    : ["pick", "move", ...(showAddress ? (["address"] as const) : [])];
  const canResume = trip.status === "paused" && !closed && !opts.locked && !movedAway;
  const primary: TripAction | null = opts.locked || closed || movedAway || canResume ? null
    : moveOnly ? (opts.trial ? null : "move") : trip.status === "upcoming" ? "pick" : null;
  // Same rules the server applies to one day.
  const canPause = trip.status === "upcoming" && !opts.locked && !movedAway && !opts.trial;
  // A hold, a lapsed pause and a failed drop can only be moved.
  return {
    av,
    primary,
    resume: { day: canResume },
    pause: canPause,
    rows: keys.map((key) => {
      const meals = key === "pick" && !!ctx.quantity;
      return { key, label: meals ? "Choose meals" : ACTION_LABEL[key], short: meals ? "Choose" : ACTION_SHORT[key], av: key === "pick" ? pickAv : (av[key] as Availability) };
    }),
    bar: (closed || opts.locked ? [] : movedAway ? (showAddress ? ["address"] : []) : moveOnly ? (opts.trial ? [] : ["move"]) : opts.trial ? ["pick"] : ["pick", "move"]) as TripAction[],
    closedReason: movedAway ? null : closed ? av.pick.why : null,
    goTo: opts.movedTo ?? (trip.status === "combined-into" ? trip.mergedInto : trip.status === "rescheduled" || trip.status === "holiday" ? (trip.movedTo ?? null) : null),
  };
}

export const ACTION_SHORT: Record<TripAction, string> = {
  pick: "Edit meal",
  swap: "Swap",
  move: "Move",
  address: "Address",
};
