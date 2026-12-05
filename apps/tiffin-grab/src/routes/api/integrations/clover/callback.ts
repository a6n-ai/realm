import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/integrations/clover/callback/route";
import { otherMethods } from "../../../../lib/other-methods";

export const Route = createFileRoute("/api/integrations/clover/callback")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: ({ request }) => GET(request),
    },
  },
});
