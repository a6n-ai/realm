import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/notifications/campaigns/attachments/route";
import { otherMethods } from "../../../../lib/other-methods";

export const Route = createFileRoute("/api/notifications/campaigns/attachments")({
  server: {
    handlers: {
      ANY: otherMethods("POST"),
      POST: ({ request }) => POST(request),
    },
  },
});
