import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/.well-known/poppy.json/route";
import { otherMethods } from "../../lib/other-methods";

export const Route = createFileRoute("/.well-known/poppy.json")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: () => GET(),
    },
  },
});
