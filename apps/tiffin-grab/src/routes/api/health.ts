import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/health/route";
import { otherMethods } from "../../lib/other-methods";

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: () => GET(),
    },
  },
});
