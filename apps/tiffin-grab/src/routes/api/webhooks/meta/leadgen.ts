import { createFileRoute } from "@tanstack/react-router";
import { GET, POST } from "@/app/api/webhooks/meta/leadgen/route";

export const Route = createFileRoute("/api/webhooks/meta/leadgen")({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
      POST: ({ request }) => POST(request),
    },
  },
});
