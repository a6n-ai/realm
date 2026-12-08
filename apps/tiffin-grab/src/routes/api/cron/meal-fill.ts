import { createFileRoute } from "@tanstack/react-router";
import { GET, POST } from "@/app/api/cron/meal-fill/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/cron/meal-fill")({
  server: {
    handlers: {
      ANY: otherMethods("GET", "POST"),
      GET: ({ request }) => GET(request),
      POST: ({ request }) => POST(request),
    },
  },
});
