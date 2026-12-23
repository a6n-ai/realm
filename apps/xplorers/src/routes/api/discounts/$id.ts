import { createFileRoute } from "@tanstack/react-router";
import { DELETE, GET, PATCH, PUT } from "@/app/api/discounts/[id]/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/discounts/$id")({
  server: {
    handlers: {
      ANY: otherMethods("GET", "PUT", "PATCH", "DELETE"),
      GET: ({ request, params }) => GET(request, { params: Promise.resolve(params) }),
      PUT: ({ request, params }) => PUT(request, { params: Promise.resolve(params) }),
      PATCH: ({ request, params }) => PATCH(request, { params: Promise.resolve(params) }),
      DELETE: ({ request, params }) => DELETE(request, { params: Promise.resolve(params) }),
    },
  },
});
