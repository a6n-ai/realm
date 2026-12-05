import { createFileRoute } from "@tanstack/react-router";
import { GET, POST } from "@/app/api/cron/complete-plans/route";

export const Route = createFileRoute("/api/cron/complete-plans")({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
      POST: ({ request }) => POST(request),
    },
  },
});
