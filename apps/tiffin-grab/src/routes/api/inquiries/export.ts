import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/inquiries/export/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/inquiries/export")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: ({ request }) => GET(request),
    },
  },
});
