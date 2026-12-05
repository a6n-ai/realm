import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/webhooks/ses/route";

export const Route = createFileRoute("/api/webhooks/ses")({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
});
