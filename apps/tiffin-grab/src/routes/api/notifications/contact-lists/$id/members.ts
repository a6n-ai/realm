import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/notifications/contact-lists/[id]/members/route";
import { otherMethods } from "../../../../../lib/other-methods";

export const Route = createFileRoute("/api/notifications/contact-lists/$id/members")({
  server: {
    handlers: {
      ANY: otherMethods("POST"),
      POST: ({ request, params }) => POST(request, { params: Promise.resolve(params) }),
    },
  },
});
