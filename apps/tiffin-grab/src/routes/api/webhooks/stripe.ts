import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/webhooks/stripe/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/webhooks/stripe")({
  server: {
    handlers: {
      ANY: otherMethods("POST"),
      POST: ({ request }) => POST(request),
    },
  },
});
