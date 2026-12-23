import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/notifications/campaigns/audience-count/route";
import { otherMethods } from "../../../../lib/other-methods";

export const Route = createFileRoute("/api/notifications/campaigns/audience-count")({
  server: {
    handlers: {
      ANY: otherMethods("POST"),
      POST: ({ request }) => POST(request),
    },
  },
});
