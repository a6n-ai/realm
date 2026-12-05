import { createFileRoute } from "@tanstack/react-router";
import { GET, POST } from "@/app/api/cron/notifications/route";

export const Route = createFileRoute("/api/cron/notifications")({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
      POST: ({ request }) => POST(request),
    },
  },
});
