import { cronJobRoute } from "@/lib/cron/route";
import { clampDays, parseMode } from "@/lib/optimoroute/sync";

// Push and pull are separate runs: a person plans routes in OptimoRoute in between, so pulling right after a push
// reads an empty plan. A missing OPTIMOROUTE_API_KEY is a failed run (500).
export const dynamic = "force-dynamic";

export const { GET, POST } = cronJobRoute("optimoroute-sync", {
  input: (request) => {
    const params = new URL(request.url).searchParams;
    return { mode: parseMode(params.get("mode")), days: clampDays(params.get("days")) };
  },
});
