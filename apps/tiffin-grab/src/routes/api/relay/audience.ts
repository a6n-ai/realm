import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/relay/audience/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/relay/audience")({
  server: {
    handlers: {
      ANY: otherMethods("POST"),
      POST: ({ request }) => POST(request),
    },
  },
});
