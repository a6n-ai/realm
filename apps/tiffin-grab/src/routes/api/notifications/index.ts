import { createFileRoute } from "@tanstack/react-router";
import { GET, POST, DELETE } from "@/app/api/notifications/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/notifications/")({
  server: {
    handlers: {
      ANY: otherMethods("GET", "POST", "DELETE"),
      GET: () => GET(),
      POST: ({ request }) => POST(request),
      DELETE: ({ request }) => DELETE(request),
    },
  },
});
