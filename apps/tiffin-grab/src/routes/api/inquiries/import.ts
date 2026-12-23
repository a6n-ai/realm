import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/inquiries/import/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/inquiries/import")({
  server: {
    handlers: {
      ANY: otherMethods("POST"),
      POST: ({ request }) => POST(request),
    },
  },
});
