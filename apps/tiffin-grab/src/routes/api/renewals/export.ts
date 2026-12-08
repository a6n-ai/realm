import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/renewals/export/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/renewals/export")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: ({ request }) => GET(request),
    },
  },
});
