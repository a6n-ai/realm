import { notFound } from "next/navigation";
import { createServerFn } from "@tanstack/react-start";
import { parseSort } from "@foundry/design-system/list-sort";
import { parseFilterState } from "@/components/ds";
import { can } from "@/lib/auth/guards";
import { CRON_RUN_FACETS } from "@/lib/cron/facets";
import { CRON_JOBS, nextCronRun } from "@/lib/cron/jobs";
import { listCronRunsPage, recentCronRuns } from "@/lib/cron/run";
import { listCustomerActivitiesPage, type CustomerActivitySortColumn } from "@/lib/customer-activity/customer-activities-list.service";
import { CUSTOMER_ACTIVITY_FACETS } from "@/lib/customer-activity/log-facets";
import { requestNow } from "@/lib/dates/request-now";
import { withExplicitDates } from "@/lib/list/default-month";
import { SETTINGS_ACTIVITY_FACETS } from "@/lib/order-activity/log-facets";
import { listOrderActivitiesPage, type ActivitySortColumn } from "@/lib/order-activity/order-activities-list.service";
import { getAppSettings } from "@/lib/settings";
import { guard } from "./guarded";

// Loaders of the scheduled-jobs and activity-log settings pages: the same permission and reads as each Next page.
const search = (raw: unknown) => raw as Record<string, string | undefined>;
const ACTIVITY_SORT = ["time", "customer", "action", "actor"] as const satisfies readonly ActivitySortColumn[];
const CUSTOMER_SORT = ["time"] as const satisfies readonly CustomerActivitySortColumn[];

export const loadScheduledJobs = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  const [{ timezone }, runs] = await Promise.all([getAppSettings(), recentCronRuns(CRON_JOBS.map((j) => j.key), 1)]);
  return { timezone, now: requestNow(), last: Object.fromEntries(CRON_JOBS.flatMap((j) => (runs.get(j.key)?.[0] ? [[j.key, runs.get(j.key)![0]!]] : []))) };
});

export const loadScheduledJob = createServerFn({ method: "GET" })
  .validator((raw: unknown) => raw as { job: string; search: Record<string, string | undefined> })
  .handler(async ({ data }) => {
    await guard({ settings: ["read"] });
    const job = CRON_JOBS.find((j) => j.key === data.job);
    if (!job) notFound();
    const now = requestNow();
    const { condition, page } = parseFilterState(CRON_RUN_FACETS, await withExplicitDates(data.search));
    const [{ timezone }, recent, result] = await Promise.all([getAppSettings(), recentCronRuns([job.key], 1), listCronRunsPage(job.key, condition, page)]);
    return { key: job.key, timezone, now, next: job.cron ? nextCronRun(job.cron, now) : null, last: recent.get(job.key)?.[0] ?? null, rows: result.items, total: result.total, page: page.page, size: page.size };
  });

export const loadLogsTabs = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  return { canCustomer: await can({ customer: ["read"] }) };
});

export const loadActivityLog = createServerFn({ method: "GET" })
  .validator(search)
  .handler(async ({ data }) => {
    await guard({ settings: ["read"] });
    const sp = await withExplicitDates(data);
    const sort = parseSort(sp, ACTIVITY_SORT, { column: "time", dir: "desc" });
    const { condition, page } = parseFilterState(SETTINGS_ACTIVITY_FACETS, sp);
    const result = await listOrderActivitiesPage(condition, page, sort);
    return { rows: result.items, total: result.total, page: page.page, size: page.size, sort };
  });

export const loadCustomerLog = createServerFn({ method: "GET" })
  .validator(search)
  .handler(async ({ data }) => {
    await guard({ settings: ["read"] });
    // A second permission: without it the query is not run and nothing leaves the server.
    if (!(await can({ customer: ["read"] }))) return null;
    const sp = await withExplicitDates(data);
    const sort = parseSort(sp, CUSTOMER_SORT, { column: "time", dir: "desc" });
    const { condition, page } = parseFilterState(CUSTOMER_ACTIVITY_FACETS, sp);
    const result = await listCustomerActivitiesPage(condition, page, sort);
    return { rows: result.items, total: result.total, page: page.page, size: page.size, sort };
  });
