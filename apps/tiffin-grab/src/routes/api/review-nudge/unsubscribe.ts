import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/review-nudge/unsubscribe/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/review-nudge/unsubscribe")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: ({ request }) => GET(request),
    },
  },
});
