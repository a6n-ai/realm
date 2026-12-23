import { createFileRoute } from "@tanstack/react-router";
import { GET, POST } from "@/app/api/webhooks/meta/leadgen/route";
import { otherMethods } from "../../../../lib/other-methods";

export const Route = createFileRoute("/api/webhooks/meta/leadgen")({
  server: {
    handlers: {
      ANY: otherMethods("GET", "POST"),
      GET: ({ request }) => GET(request),
      POST: ({ request }) => POST(request),
    },
  },
});
