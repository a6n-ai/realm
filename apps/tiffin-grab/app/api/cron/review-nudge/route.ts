import { cronJobRoute } from "@/lib/cron/route";

export const dynamic = "force-dynamic";

export const { GET, POST } = cronJobRoute("review-nudge");
