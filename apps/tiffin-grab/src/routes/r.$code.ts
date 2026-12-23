import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/(public)/r/[code]/route";
import { otherMethods } from "../lib/other-methods";

export const Route = createFileRoute("/r/$code")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: ({ request, params }) => GET(request, { params: Promise.resolve(params) }),
    },
  },
});
