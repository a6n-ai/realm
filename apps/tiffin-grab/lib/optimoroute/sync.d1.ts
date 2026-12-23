import { addDaysIso } from "@foundry/commons/util/dates";
import type { Db } from "@/db/d1/client";
import { appTodayIso } from "@/lib/dates/today";
import type { CalendarDeps } from "@/lib/deliveries/calendar/deps";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { getOptimoRouteConfig, optimoRouteApiKey } from "./config";
import { pullRoutes } from "./pull.d1";
import { pushDay } from "./push.d1";
import { syncDates, type SyncDay, type SyncMode, type SyncSummary } from "./sync.pure";

/**
 * Unattended, so it never removes: deleting a stop from data that may be mid-edit needs a human. Stale counts are reported.
 * `apiKey` is the Worker secret, passed in by the caller that read it from its environment.
 */
export async function runScheduledSync(
  db: Db,
  deps: CalendarDeps,
  opts: { mode?: SyncMode; daysAhead?: number; dates?: string[]; apiKey?: string | null } = {},
): Promise<SyncSummary> {
  const mode = opts.mode ?? "push";
  const cfg = await getOptimoRouteConfig();
  if (!cfg.installed) return { mode, ran: false, skipped: "plugin not installed", days: [] };
  if (!(opts.apiKey ?? optimoRouteApiKey())) return { mode, ran: false, skipped: "OPTIMOROUTE_API_KEY not set", days: [] };

  const { timezone } = await getAppSettings();
  const dates = opts.dates?.length ? opts.dates : syncDates(appTodayIso(timezone), opts.daysAhead ?? 1);

  const days: SyncDay[] = [];
  for (const date of dates) {
    // Sequential across dates: each date is already concurrency-bounded, and OptimoRoute's cap is per account.
    const day: SyncDay = { date };
    try {
      if (mode === "push" || mode === "both") {
        const result = await pushDay(db, deps, date);
        day.push = { pushed: result.pushed, failed: result.failed, staleCount: result.staleCount };
      }
      if (mode === "pull" || mode === "both") {
        const result = await pullRoutes(db, date);
        day.pull = { matched: result.matched, cleared: result.cleared };
      }
    } catch (e) {
      // One bad date must not stop the rest: a run that half-works and says so beats one that aborts on day 1 of 7.
      day.error = e instanceof Error ? e.message : "Unknown error";
    }
    days.push(day);
  }
  return { mode, ran: true, days };
}
