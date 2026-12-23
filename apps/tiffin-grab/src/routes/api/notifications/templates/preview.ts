import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/notifications/templates/preview/route";
import { otherMethods } from "../../../../lib/other-methods";

export const Route = createFileRoute("/api/notifications/templates/preview")({
  server: {
    handlers: {
      ANY: otherMethods("POST"),
      POST: ({ request }) => POST(request),
    },
  },
});
