import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/notifications/campaigns/[id]/retry-failed/route";
import { otherMethods } from "../../../../../lib/other-methods";

export const Route = createFileRoute("/api/notifications/campaigns/$id/retry-failed")({
  server: {
    handlers: {
      ANY: otherMethods("POST"),
      POST: ({ request, params }) => POST(request, { params: Promise.resolve(params) }),
    },
  },
});
