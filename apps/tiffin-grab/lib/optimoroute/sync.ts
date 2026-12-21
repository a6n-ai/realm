import { appTodayIso } from "@/lib/dates/today";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { getOptimoRouteConfig, optimoRouteApiKey } from "./config";
import { pushDay } from "./push";
import { pullRoutes } from "./pull";
import { MAX_DAYS_AHEAD, clampDays, parseMode, syncDates, type SyncDay, type SyncMode, type SyncSummary } from "./sync.pure";

export { MAX_DAYS_AHEAD, clampDays, parseMode, syncDates, type SyncDay, type SyncMode, type SyncSummary };

/**
 * Unattended, so it never removes: deleting a stop from data that may be mid-edit needs a human. Stale counts are
 * reported.
 */
export async function runScheduledSync(opts: {
  mode?: SyncMode;
  daysAhead?: number;
  /** Exact dates instead of today + 1..daysAhead (Settings → Run now). */
  dates?: string[];
} = {}): Promise<SyncSummary> {
  const mode = opts.mode ?? "push";
  const daysAhead = opts.daysAhead ?? 1;

  const cfg = await getOptimoRouteConfig();
  if (!cfg.installed) return { mode, ran: false, skipped: "plugin not installed", days: [] };
  if (!optimoRouteApiKey()) return { mode, ran: false, skipped: "OPTIMOROUTE_API_KEY not set", days: [] };

  const { timezone } = await getAppSettings();
  const dates = opts.dates?.length ? opts.dates : syncDates(appTodayIso(timezone), daysAhead);

  const days: SyncDay[] = [];
  for (const date of dates) {
    // Sequential across dates: each date is already concurrency-bounded internally, and
    // OptimoRoute's cap is per account, not per request batch.
    const day: SyncDay = { date };
    try {
      if (mode === "push" || mode === "both") {
        const result = await pushDay(date);
        day.push = { pushed: result.pushed, failed: result.failed, staleCount: result.staleCount };
      }
      if (mode === "pull" || mode === "both") {
        const result = await pullRoutes(date);
        day.pull = { matched: result.matched, cleared: result.cleared };
      }
    } catch (e) {
      // One bad date must not stop the rest — a cron run that half-works and says so beats
      // one that aborts on day 1 of 7.
      day.error = e instanceof Error ? e.message : "Unknown error";
    }
    days.push(day);
  }

  return { mode, ran: true, days };
}
