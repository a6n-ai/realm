import { createFileRoute } from "@tanstack/react-router";
import { GET, POST } from "@/app/api/cron/review-nudge/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/cron/review-nudge")({
  server: {
    handlers: {
      ANY: otherMethods("GET", "POST"),
      GET: ({ request }) => GET(request),
      POST: ({ request }) => POST(request),
    },
  },
});
