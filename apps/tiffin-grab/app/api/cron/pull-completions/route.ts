import { cronJobRoute } from "@/lib/cron/route";

// Nightly reconcile with OptimoRoute. PULL-ONLY and safe unattended: "success" marks the day delivered (the only
// automatic way tiffins left goes down), "failed" marks it not delivered, an open or unmatched stop waits for staff.
export const dynamic = "force-dynamic";

export const { GET, POST } = cronJobRoute("pull-completions");
