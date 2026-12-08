import { createFileRoute } from "@tanstack/react-router";
import { DELETE } from "@/app/api/notifications/contact-lists/[id]/route";
import { otherMethods } from "../../../../../lib/other-methods";

export const Route = createFileRoute("/api/notifications/contact-lists/$id/")({
  server: {
    handlers: {
      ANY: otherMethods("DELETE"),
      DELETE: ({ request, params }) => DELETE(request, { params: Promise.resolve(params) }),
    },
  },
});
