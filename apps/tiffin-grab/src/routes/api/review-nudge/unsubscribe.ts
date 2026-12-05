import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/review-nudge/unsubscribe/route";

export const Route = createFileRoute("/api/review-nudge/unsubscribe")({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
});
