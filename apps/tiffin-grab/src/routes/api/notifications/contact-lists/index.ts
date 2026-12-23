import { createFileRoute } from "@tanstack/react-router";
import { GET, POST } from "@/app/api/notifications/contact-lists/route";
import { otherMethods } from "../../../../lib/other-methods";

export const Route = createFileRoute("/api/notifications/contact-lists/")({
  server: {
    handlers: {
      ANY: otherMethods("GET", "POST"),
      GET: ({ request }) => GET(request),
      POST: ({ request }) => POST(request),
    },
  },
});
