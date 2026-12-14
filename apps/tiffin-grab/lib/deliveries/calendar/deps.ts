import type { CutoffSettings } from "@/lib/settings/cutoff-hour";
import type { TrialDays } from "@/lib/deliveries/schedule/delivery-days";
import type { OrderRow } from "./calendar";
import type { MoveEnv } from "./moves";

/** The read-only facts calendar work needs about an order. Production wires the real catalog and settings; tests hand in fixed ones. */
export type CalendarDeps = {
  /** Cutoff rules and timezone for this order's plan category. */
  settings(order: OrderRow): Promise<CutoffSettings>;
  /** Weekday keys this order can be delivered on (loadPlanDays). */
  planDays(order: OrderRow, o?: { trial?: TrialDays; weekdaysOnly?: boolean }): Promise<Set<string>>;
  isWeekly(order: OrderRow): Promise<boolean>;
  moveEnv(order: OrderRow): Promise<MoveEnv>;
};

/** A delivery stop OptimoRoute still holds: the caller removes it after the commit. */
export type SyncedStop = { publicId: string; routeSyncedAt: number | null };
