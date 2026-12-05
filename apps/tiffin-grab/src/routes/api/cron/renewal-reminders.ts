import { createFileRoute } from "@tanstack/react-router";
import { GET, POST } from "@/app/api/cron/renewal-reminders/route";

export const Route = createFileRoute("/api/cron/renewal-reminders")({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
      POST: ({ request }) => POST(request),
    },
  },
});
