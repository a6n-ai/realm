import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/map/tiles/[z]/[x]/[y]/route";
import { otherMethods } from "../../../../../../lib/other-methods";

export const Route = createFileRoute("/api/map/tiles/$z/$x/$y")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: ({ request, params }) => GET(request, { params: Promise.resolve(params) }),
    },
  },
});
