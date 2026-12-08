import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/customers/export/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/customers/export")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: ({ request }) => GET(request),
    },
  },
});
