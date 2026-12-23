import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/notifications/unsubscribed/export/route";
import { otherMethods } from "../../../../lib/other-methods";

export const Route = createFileRoute("/api/notifications/unsubscribed/export")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: ({ request }) => GET(request),
    },
  },
});
