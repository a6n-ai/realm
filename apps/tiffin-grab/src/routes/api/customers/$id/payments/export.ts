import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/customers/[id]/payments/export/route";
import { otherMethods } from "../../../../../lib/other-methods";

export const Route = createFileRoute("/api/customers/$id/payments/export")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: ({ request, params }) => GET(request, { params: Promise.resolve(params) }),
    },
  },
});
