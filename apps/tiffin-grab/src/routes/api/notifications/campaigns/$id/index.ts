import { createFileRoute } from "@tanstack/react-router";
import { PATCH, DELETE } from "@/app/api/notifications/campaigns/[id]/route";
import { otherMethods } from "../../../../../lib/other-methods";

export const Route = createFileRoute("/api/notifications/campaigns/$id/")({
  server: {
    handlers: {
      ANY: otherMethods("PATCH", "DELETE"),
      PATCH: ({ request, params }) => PATCH(request, { params: Promise.resolve(params) }),
      DELETE: ({ request, params }) => DELETE(request, { params: Promise.resolve(params) }),
    },
  },
});
