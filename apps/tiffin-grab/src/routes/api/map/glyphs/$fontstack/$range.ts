import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/map/glyphs/[fontstack]/[range]/route";
import { otherMethods } from "../../../../../lib/other-methods";

export const Route = createFileRoute("/api/map/glyphs/$fontstack/$range")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: ({ request, params }) => GET(request, { params: Promise.resolve(params) }),
    },
  },
});
