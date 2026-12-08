import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/notifications/contact-lists/[id]/import/route";
import { otherMethods } from "../../../../../lib/other-methods";

export const Route = createFileRoute("/api/notifications/contact-lists/$id/import")({
  server: {
    handlers: {
      ANY: otherMethods("POST"),
      POST: ({ request, params }) => POST(request, { params: Promise.resolve(params) }),
    },
  },
});
