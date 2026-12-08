import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/map/style/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/map/style")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: () => GET(),
    },
  },
});
