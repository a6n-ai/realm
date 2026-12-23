import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/notifications/campaigns/[id]/review/route";
import { otherMethods } from "../../../../../lib/other-methods";

export const Route = createFileRoute("/api/notifications/campaigns/$id/review")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: ({ request, params }) => GET(request, { params: Promise.resolve(params) }),
    },
  },
});
