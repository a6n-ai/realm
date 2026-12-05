import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/relay/audience/route";

export const Route = createFileRoute("/api/relay/audience")({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
});
