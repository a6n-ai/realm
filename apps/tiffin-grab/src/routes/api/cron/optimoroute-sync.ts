import { createFileRoute } from "@tanstack/react-router";
import { GET, POST } from "@/app/api/cron/optimoroute-sync/route";

export const Route = createFileRoute("/api/cron/optimoroute-sync")({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
      POST: ({ request }) => POST(request),
    },
  },
});
