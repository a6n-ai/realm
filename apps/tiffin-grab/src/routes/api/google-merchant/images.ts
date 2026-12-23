import { createFileRoute } from "@tanstack/react-router";
import { GET, POST } from "@/app/api/google-merchant/images/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/google-merchant/images")({
  server: {
    handlers: {
      ANY: otherMethods("GET", "POST"),
      GET: () => GET(),
      POST: ({ request }) => POST(request),
    },
  },
});
