import { syncAllGroupContactLists } from "@/lib/customer-groups/group-lists.d1";
import { relayRpc } from "@/lib/relay/client";
import { zonedDateIso } from "@foundry/commons";
import { DAY_MS } from "@foundry/commons/util/dates";
import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Condition, FilterCondition } from "@foundry/commons/model/condition";
import type { Page, PageRequest } from "@foundry/commons/util/pagination";
import { columnResolver, conditionToSql } from "@foundry/database";
import { createLogger } from "@foundry/commons/logger";
import { db } from "@/db/d1/client";
import { cronRuns, users } from "@/db/d1/schema";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { completeFinishedOrders } from "@/lib/deliveries/calendar/complete";
import { lapseAllElapsedPauses } from "@/lib/deliveries/calendar/pause-lapse";
import { appTodayIso } from "@/lib/dates/today";
import { pullCompletions } from "@/lib/optimoroute/completions.d1";
import { pollOnce } from "@/lib/optimoroute/events.d1";
import { syncDates } from "@/lib/optimoroute/sync.pure";
import { runScheduledSync } from "@/lib/optimoroute/sync.d1";
import { isInstalled } from "@/lib/wire/config-modules.d1";
import { runSiteRefreshD1 } from "@/lib/landing/site-refresh.d1";
import { nextLocalMidnightMs } from "@/lib/landing/site-boundaries.pure";
import { merchantDepsD1 } from "@/lib/google/merchant/config.d1";
import { googleMerchantD1 } from "@/lib/google/merchant/store-config.d1";
import { syncMerchant } from "@/lib/google/merchant/sync";
import { mintRepCoupons } from "@/lib/coupons/mint-rep-coupons.d1";
import { mealFillNextAt, runMealFill } from "@/lib/menu/meal-fill.service.d1";
import { runReviewNudges } from "@/lib/notifications/review-nudge-job.d1";
import { sendRenewalReminders } from "@/lib/notifications/renewal-reminder.d1";
import { drainPending, materializeDue } from "@/lib/notifications/drain.d1";
import { reminderBookkeepingD1 } from "@/lib/renewals/effects.d1";
import { acquireLease } from "@/lib/runtime/lease.d1";
import { getAppSettingsD1, getDiscountPolicyD1 } from "@/lib/settings/settings.d1";
import { pushBlocks } from "@/lib/wire/relay-runtime.d1";
import { CRON_JOBS, type CronJobKey } from "./jobs";

const log = createLogger("cron");

type Summary = Record<string, number | string | null>;

/** `date` (YYYY-MM-DD) narrows a date-scoped job to that one day; only Run now passes it. */
type RunOptions = RunInput & { actorId: string | null };

/** `days` is the cron route's look-ahead (today + 1..days); `date` wins when both are set. `mode` is OptimoRoute's push, pull or both. */
export type RunInput = { date?: string; mode?: "push" | "pull" | "both"; days?: number };

const MERCHANT_WINDOW_MS = 20 * 60 * 60 * 1000;
// The site refresh wakes at midnight and at every promotion edge; one merchant sync a day beats Google's 30 day expiry.
async function runMerchantDaily(): Promise<string> {
  try {
    const cfg = await googleMerchantD1(db).get();
    if (!cfg.installed || !cfg.accountId) return "off";
    if (!(await acquireLease("google-merchant:sync", "daily", MERCHANT_WINDOW_MS))) return "not due";
    const r = await syncMerchant(merchantDepsD1(db));
    return r.error ? `error: ${r.error}` : `${r.pushed} pushed, ${r.removed} removed`;
  } catch {
    return "failed";
  }
}

async function syncGroupListsNightly(): Promise<Summary> {
  try {
    const r = await syncAllGroupContactLists(db, relayRpc());
    return { groupLists: r.groups, groupListsFailed: r.failed };
  } catch (err) {
    log.error({ err }, "customer group lists sync failed");
    return { groupListsFailed: "all" };
  }
}

/** What each runnable job does. Both the cron routes and Settings → Run now go through here. */
const RUNNERS: Partial<Record<CronJobKey, (opts: RunOptions) => Promise<Summary>>> = {
  "pull-completions": async ({ date: only, actorId }) => {
    if (!(await isInstalled("optimoroute"))) {
      log.info("OptimoRoute is not installed; skipping pull-completions");
      return { skipped: "off" };
    }
    // Yesterday too: a schedule can fire hours late, and past local midnight "today" is the next, still-unrun day. Re-pulling a
    // settled day is a no-op, since only scheduled and skipped rows load.
    const { timezone } = await getAppSettingsD1(db);
    const now = Date.now();
    const dates = only ? [only] : [zonedDateIso(now - DAY_MS, timezone), zonedDateIso(now, timezone)];
    const summary = { dates: dates.join(", "), confirmed: 0, notDelivered: 0, awaiting: 0, unmatched: 0, ambiguous: 0 };
    for (const date of dates) {
      const r = await pullCompletions(db, date, actorId);
      summary.confirmed += r.outcomes.filter((o) => o.action === "confirmed").length;
      summary.notDelivered += r.outcomes.filter((o) => o.action === "skipped").length;
      summary.awaiting += r.pendingCount;
      summary.unmatched += r.unmatched.length;
      summary.ambiguous += r.ambiguous.length;
    }
    return summary;
  },
  "optimoroute-sync": async ({ date, mode = "push", days = 1 }): Promise<Summary> => {
    const { timezone } = await getAppSettingsD1(db);
    const dates = date ? [date] : syncDates(appTodayIso(timezone), days);
    const r = await runScheduledSync(db, d1CalendarDeps(db), { mode, dates });
    if (!r.ran) throw new Error(`Not run: ${r.skipped}`);
    const errors = r.days.filter((d) => d.error);
    // One bad date must not hide the rest: fail only when every date failed.
    if (errors.length === r.days.length) throw new Error(errors[0]!.error);
    const total = (pick: (d: (typeof r.days)[number]) => number | undefined) => r.days.reduce((n, d) => n + (pick(d) ?? 0), 0);
    return {
      mode,
      dates: dates.join(", "),
      pushed: total((d) => d.push?.pushed),
      failed: total((d) => d.push?.failed),
      stale: total((d) => d.push?.staleCount),
      matched: total((d) => d.pull?.matched),
      cleared: total((d) => d.pull?.cleared),
      errors: errors.length,
    };
  },
  "optimo-events": async () => {
    const r = await pollOnce(db);
    return typeof r === "string" ? { skipped: r } : r;
  },
  "complete-plans": async () => {
    const deps = d1CalendarDeps(db);
    // First: a paused day past cutoff is a hold, not live debt or a stranded pause, when plans are judged.
    // The conversion can never stop plans from closing.
    let pauses: Summary = { lapseChecked: 0, lapsed: 0, lapseFailed: 0 };
    try {
      const r = await lapseAllElapsedPauses(db, deps);
      pauses = { lapseChecked: r.checked, lapsed: r.lapsed, lapseFailed: r.failed };
    } catch (err) {
      log.error({ err }, "lapse elapsed pauses failed");
      pauses = { lapseChecked: 0, lapsed: 0, lapseFailed: "all" };
    }
    const done = await completeFinishedOrders(db, deps);
    // A member who has paid since the group last changed joins its list in Relay.
    const lists = await syncGroupListsNightly();
    return { ...pauses, checked: done.checked, completed: done.completed, ...lists };
  },
  "renewal-reminders": async () => {
    const { timezone } = await getAppSettingsD1(db);
    return sendRenewalReminders(db, { timezone, bookkeeping: reminderBookkeepingD1(db) });
  },
  "campaign-wake": async () => {
    const { runTick } = await import("@/lib/notifications/tick");
    return runTick();
  },
  "site-refresh": async () => {
    const r = await runSiteRefreshD1(db);
    const merchant = await runMerchantDaily();
    return { revalidated: r.revalidated ? "yes" : "no", followUp: r.followUp ? "yes" : "no", nextAt: r.nextAt, merchant };
  },
  "meal-fill": async () => {
    const { scheduleMealFillWake } = await import("@/lib/runtime/workflow-wake");
    try {
      return { ...(await runMealFill(db, d1CalendarDeps(db))) };
    } finally {
      // Booked even when the run threw: a failed run must not end the chain.
      const { timezone } = await getAppSettingsD1(db).catch(() => ({ timezone: APP_DEFAULTS.timezone }));
      await scheduleMealFillWake(await mealFillNextAt(db, Date.now(), timezone, nextLocalMidnightMs));
    }
  },
  "review-nudge": async () => ({ ...(await runReviewNudges(db)) }),
  "mint-rep-coupons": async () => ({
    ...(await mintRepCoupons(db, { timezone: async () => (await getAppSettingsD1(db)).timezone, discountPolicy: () => getDiscountPolicyD1(db) })),
  }),
  notifications: async () => {
    const materialized = await materializeDue(db);
    const processed = await drainPending(db);
    const { emailViaRelay } = await import("@/lib/runtime/env");
    const blocks = emailViaRelay() ? await pushBlocks() : null;
    // The tick chains the rest.
    if (blocks?.pending) await (await import("@/lib/notifications/outbox-signal")).signalOutbox();
    return { campaignsStarted: materialized, sent: processed, ...(blocks ? { blocksPushed: blocks.pushed } : {}) };
  },
};

export function isRunnable(job: string): job is CronJobKey {
  // review-nudge, mint-rep-coupons and optimo-events run on a schedule only: no Run now.
  return job in RUNNERS && !!CRON_JOBS.find((j) => j.key === job)?.runnable;
}

/** Runs a job and records it in cron_runs. Never throws: the result says ok or not. */
export async function runCronJob(
  job: CronJobKey,
  trigger: "schedule" | "manual",
  actorId: string | null = null,
  input: RunInput = {},
) {
  const runner = RUNNERS[job];
  if (!runner) return { ok: false as const, error: `${job} can't be run here` };
  const [row] = await db.insert(cronRuns).values({ job, trigger, startedAt: Date.now(), createdBy: actorId } as never).returning({ id: cronRuns.id });
  try {
    const summary = await runner({ ...input, actorId });
    await db.update(cronRuns).set({ finishedAt: Date.now(), ok: true, summary }).where(eq(cronRuns.id, row!.id));
    return { ok: true as const, summary };
  } catch (err) {
    log.error({ err, job }, "cron job failed");
    const error = err instanceof Error ? err.message : String(err);
    await db.update(cronRuns).set({ finishedAt: Date.now(), ok: false, error: error.slice(0, 500) }).where(eq(cronRuns.id, row!.id));
    return { ok: false as const, error };
  }
}

export type CronRunRow = typeof cronRuns.$inferSelect;

export async function recentCronRuns(jobs: string[], perJob = 5): Promise<Map<string, CronRunRow[]>> {
  const rows = jobs.length
    ? await db.select().from(cronRuns).where(inArray(cronRuns.job, jobs)).orderBy(desc(cronRuns.startedAt)).limit(jobs.length * 50)
    : [];
  const byJob = new Map<string, CronRunRow[]>();
  for (const r of rows) {
    const list = byJob.get(r.job) ?? [];
    if (list.length < perJob) list.push(r);
    byJob.set(r.job, list);
  }
  return byJob;
}

/** One run as the history table shows it. No bigints: it crosses to a client component. */
export type CronRunListRow = {
  publicId: string;
  trigger: string;
  startedAt: number;
  finishedAt: number | null;
  ok: boolean | null;
  summary: Record<string, number | string | null> | null;
  error: string | null;
  actorName: string | null;
};

function runsResolver() {
  const base = columnResolver({ trigger: cronRuns.trigger, startedAt: cronRuns.startedAt });
  return (f: FilterCondition) => {
    if (f.field === "status") {
      if (f.value === "ok") return eq(cronRuns.ok, true);
      if (f.value === "failed") return eq(cronRuns.ok, false);
      if (f.value === "running") return isNull(cronRuns.finishedAt);
      return undefined;
    }
    return base(f);
  };
}

export async function listCronRunsPage(job: string, condition: Condition | undefined, page: PageRequest): Promise<Page<CronRunListRow>> {
  const where = and(eq(cronRuns.job, job), conditionToSql(condition, runsResolver()));
  const [items, [{ count }]] = await Promise.all([
    db
      .select({
        publicId: cronRuns.id,
        trigger: cronRuns.trigger,
        startedAt: cronRuns.startedAt,
        finishedAt: cronRuns.finishedAt,
        ok: cronRuns.ok,
        summary: cronRuns.summary,
        error: cronRuns.error,
        actorName: users.name,
      })
      .from(cronRuns)
      .leftJoin(users, eq(users.id, cronRuns.createdBy))
      .where(where)
      .orderBy(desc(cronRuns.startedAt), desc(cronRuns.id))
      .limit(page.size)
      .offset(pageOffset(page.page, page.size)),
    db.select({ count: sql<number>`cast(count(*) as integer)` }).from(cronRuns).where(where),
  ]);
  return { items, total: count, page: page.page, size: page.size };
}
