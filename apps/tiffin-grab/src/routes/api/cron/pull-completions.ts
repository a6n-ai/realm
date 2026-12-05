import { createFileRoute } from "@tanstack/react-router";
import { GET, POST } from "@/app/api/cron/pull-completions/route";

export const Route = createFileRoute("/api/cron/pull-completions")({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
      POST: ({ request }) => POST(request),
    },
  },
});
