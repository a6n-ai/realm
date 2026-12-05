import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/.well-known/api-catalog/route";
import { otherMethods } from "../../lib/other-methods";

export const Route = createFileRoute("/.well-known/api-catalog")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: () => GET(),
    },
  },
});
