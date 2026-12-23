import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/(public)/wa/route";
import { otherMethods } from "../lib/other-methods";

export const Route = createFileRoute("/wa")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: ({ request }) => GET(request),
    },
  },
});
