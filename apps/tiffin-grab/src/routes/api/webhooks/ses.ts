import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/webhooks/ses/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/webhooks/ses")({
  server: {
    handlers: {
      ANY: otherMethods("POST"),
      POST: ({ request }) => POST(request),
    },
  },
});
