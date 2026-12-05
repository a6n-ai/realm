import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/map/sprites/[file]/route";
import { otherMethods } from "../../../../lib/other-methods";

export const Route = createFileRoute("/api/map/sprites/$file")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: ({ request, params }) => GET(request, { params: Promise.resolve(params) }),
    },
  },
});
