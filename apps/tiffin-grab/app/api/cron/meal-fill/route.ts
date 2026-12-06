import { cronJobRoute } from "@/lib/cron/route";

// A MealFillWake Workflow calls this at each meal delivery's cutoff and at local midnight; the run
// books the next wake. Recorded in cron_runs. Fail-closed CRON_SECRET.
export const dynamic = "force-dynamic";

export const { GET, POST } = cronJobRoute("meal-fill", {
  shape: (result) => (result.ok ? { ok: true, ...result.summary } : result),
});
