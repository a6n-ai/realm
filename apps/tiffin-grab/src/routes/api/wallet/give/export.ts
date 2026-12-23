import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/wallet/give/export/route";
import { otherMethods } from "../../../../lib/other-methods";

export const Route = createFileRoute("/api/wallet/give/export")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: ({ request }) => GET(request),
    },
  },
});
