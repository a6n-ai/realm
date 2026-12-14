import type { CutoffSettings } from "@/lib/settings/cutoff-hour";
import type { DayOfWeek, TrialDays } from "@/lib/deliveries/schedule/delivery-days";
import type { OrderRow } from "./calendar";
import type { MoveEnv } from "./moves";

/** The read-only facts calendar work needs about an order. Production wires the real catalog and settings; tests hand in fixed ones. */
export type CalendarDeps = {
  /** Cutoff rules and timezone for this order's plan category. */
  settings(order: OrderRow): Promise<CutoffSettings>;
  /** Weekday keys this order can be delivered on (loadPlanDays). */
  planDays(order: OrderRow, o?: { trial?: TrialDays; weekdaysOnly?: boolean }): Promise<Set<string>>;
  isWeekly(order: OrderRow): Promise<boolean>;
  freq(order: OrderRow): Promise<{ key: string; daysPerWeek: number; weekdays: DayOfWeek[] | null }>;
  /** The meal size's own limits: null allowedDays = every day. */
  mealSize(order: OrderRow): Promise<{ allowedDays: DayOfWeek[] | null; servesWeekends: boolean }>;
  /** Days the customer's other live plans of this food category deliver on. */
  otherPlans(order: OrderRow): Promise<{ onTrip(date: string): string | null }>;
  moveEnv(order: OrderRow): Promise<MoveEnv>;
  /** Statuses of the plan's own payments (an add-on request is not part of what the plan was paid), newest first. */
  paymentStatuses(order: OrderRow): Promise<string[]>;
};

/** A delivery stop OptimoRoute still holds: the caller removes it after the commit. */
export type SyncedStop = { publicId: string; routeSyncedAt: number | null };
