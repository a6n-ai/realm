import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/notifications/contact-lists/from-segment/route";
import { otherMethods } from "../../../../lib/other-methods";

export const Route = createFileRoute("/api/notifications/contact-lists/from-segment")({
  server: {
    handlers: {
      ANY: otherMethods("POST"),
      POST: ({ request }) => POST(request),
    },
  },
});
