import { dateTimeFormat } from "@foundry/commons/util/intl-format";

// Scheduled jobs shown in Settings → Scheduled jobs. Client-safe: no server imports.
//
// `cron` mirrors .github/workflows/cron-tiffin-grab.yml (GitHub's schedule can't be read from
// the app); change both together. Times are UTC, as GitHub runs them.

export type CronJobKey = "pull-completions" | "complete-plans" | "notifications" | "campaign-wake" | "site-refresh" | "meal-fill" | "optimoroute-sync" | "review-nudge" | "mint-rep-coupons" | "renewal-reminders" | "optimo-events";

export type CronJob = {
  key: CronJobKey;
  name: string;
  description: string;
  /** UTC cron expression ("M H * * *" or "M * * * *"), or null when nothing schedules it. */
  cron: string | null;
  /** Safe for an admin to start from Settings. */
  runnable: boolean;
  /** Extra Run now fields: a day to run for, and for the route sync a push/pull choice. */
  inputs?: "date" | "sync";
};

export const CRON_JOBS: CronJob[] = [
  {
    key: "pull-completions",
    name: "OptimoRoute completion pull",
    description: "Reads yesterday's and today's delivered / failed stops from OptimoRoute. Only this or an admin marks a delivery delivered.",
    cron: "0 2 * * *",
    runnable: true,
    inputs: "date",
  },
  {
    key: "complete-plans",
    name: "Close finished plans",
    description: "First turns any paused day past its cutoff into a hold, then marks a plan Over once every delivery is done and no missed day is waiting for a make-up. Runs right after the completion pull.",
    cron: "0 2 * * *",
    runnable: true,
  },
  {
    key: "notifications",
    name: "Send pending notifications",
    description: "Emails and campaign rows send from the Queue as soon as they are created. Run this to expand any due campaign and send anything a lost signal left pending.",
    cron: null,
    runnable: true,
  },
  {
    key: "campaign-wake",
    name: "Scheduled campaign wake",
    description: "A Cloudflare Workflow wakes the app at each scheduled campaign's time (and to finish a large send), then books the next wake. Not a fixed schedule; if the last run is old while campaigns are waiting, run it here.",
    cron: null,
    runnable: true,
  },
  {
    key: "site-refresh",
    name: "Public page refresh",
    description: "A Cloudflare Workflow refreshes the public pages at local midnight, when a promotion, coupon or discount starts or ends, and 90 s after an admin edit, then books the next wake. If the last run is old, run it here to restart the chain.",
    cron: null,
    runnable: true,
  },
  {
    key: "optimoroute-sync",
    name: "OptimoRoute route sync",
    description: "Push sends a day's stops to OptimoRoute; pull reads the planned routes back so labels print in van order. Run by hand: routes are planned in OptimoRoute between the two.",
    cron: null,
    runnable: true,
    inputs: "sync",
  },
  {
    key: "renewal-reminders",
    name: "Renewal reminder emails",
    description: "Emails customers whose weekly plan's last tiffin is 5 days or 1 day away, with a one-tap link to renew. Skips anyone who already has a later plan. Each reminder goes once per plan ending.",
    cron: "0 13 * * *",
    runnable: true,
  },
  {
    key: "optimo-events",
    name: "OptimoRoute event poll",
    description: "The OptimoPoller Durable Object polls OptimoRoute's event feed every 30 s inside the delivery window and applies completions.",
    cron: null,
    runnable: false,
  },
  {
    key: "review-nudge",
    name: "Review request emails",
    description: "Asks customers for a Google review after a delivery.",
    cron: null,
    runnable: false,
  },
  {
    key: "meal-fill",
    name: "Meal cutoff fill",
    description: "A Cloudflare Workflow wakes the app at each meal delivery's cutoff (at least once a day, at local midnight) and saves the dishes for meals the customer left open. Deliveries it cannot fill show on the overview. If the last run is old, run it here to restart the chain.",
    cron: null,
    runnable: true,
  },
  {
    key: "mint-rep-coupons",
    name: "Rep coupons",
    description: "Issues each rep's daily discount coupon.",
    cron: null,
    runnable: false,
  },
];

/**
 * Next UTC run of a simple cron ("M H * * *" daily, "M * * * *" hourly) strictly after `now`.
 * ponytail: only the two shapes the workflow uses; anything else returns null.
 */
export function nextCronRun(cron: string, now: number): number | null {
  const m = /^(\d{1,2}) (\*|\d{1,2}) \* \* \*$/.exec(cron.trim());
  if (!m) return null;
  const minute = Number(m[1]);
  const d = new Date(now);
  d.setUTCSeconds(0, 0);
  if (m[2] === "*") {
    d.setUTCMinutes(minute);
    if (d.getTime() <= now) d.setUTCHours(d.getUTCHours() + 1);
    return d.getTime();
  }
  d.setUTCHours(Number(m[2]), minute);
  if (d.getTime() <= now) d.setUTCDate(d.getUTCDate() + 1);
  return d.getTime();
}

export function describeCron(cron: string | null, timezone: string, now: number): string {
  if (!cron) return "Not scheduled";
  const m = /^(\d{1,2}) (\*|\d{1,2}) \* \* \*$/.exec(cron.trim());
  if (!m) return cron;
  if (m[2] === "*") return `Every hour at :${m[1].padStart(2, "0")}`;
  const next = nextCronRun(cron, now)!;
  const time = dateTimeFormat("en-US", { timeZone: timezone, hour: "numeric", minute: "2-digit" }).format(next);
  return `Daily ${time}`;
}
