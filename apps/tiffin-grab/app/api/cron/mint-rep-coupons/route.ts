import { cronJobRoute } from "@/lib/cron/route";

// Not scheduled anywhere yet. Meant to run just after 00:00 in the app-settings timezone.
export const dynamic = "force-dynamic";

export const { GET, POST } = cronJobRoute("mint-rep-coupons");
