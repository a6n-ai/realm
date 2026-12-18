import { cronJobRoute } from "@/lib/cron/route";

// OptimoRoute is off on D1: the job records a skipped run, so the schedule keeps its history and nothing calls the planner.
export const dynamic = "force-dynamic";

export const { GET, POST } = cronJobRoute("optimoroute-sync");
