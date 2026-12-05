import { createFileRoute } from "@tanstack/react-router";
import { GET, POST } from "@/app/api/cron/public-site/route";

export const Route = createFileRoute("/api/cron/public-site")({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
      POST: ({ request }) => POST(request),
    },
  },
});
