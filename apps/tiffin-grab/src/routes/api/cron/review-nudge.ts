import { createFileRoute } from "@tanstack/react-router";
import { GET, POST } from "@/app/api/cron/review-nudge/route";

export const Route = createFileRoute("/api/cron/review-nudge")({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
      POST: ({ request }) => POST(request),
    },
  },
});
