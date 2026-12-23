import { cronJobRoute } from "@/lib/cron/route";

// Pushes (and pulls) the look-ahead days to OptimoRoute; bearer-gated and recorded in cron_runs. With the plugin off or no key it fails loudly.
export const dynamic = "force-dynamic";

export const { GET, POST } = cronJobRoute("optimoroute-sync");
