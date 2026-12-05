import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/cron/optimo-events/route";

export const Route = createFileRoute("/api/cron/optimo-events")({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
});
