import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/.well-known/ai-catalog.json/route";
import { otherMethods } from "../../lib/other-methods";

export const Route = createFileRoute("/.well-known/ai-catalog.json")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: () => GET(),
    },
  },
});
