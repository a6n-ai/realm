import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/public/v1/delivery/route";
import { otherMethods } from "../../../../../lib/other-methods";

export const Route = createFileRoute("/api/public/v1/delivery/")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: () => GET(),
    },
  },
});
