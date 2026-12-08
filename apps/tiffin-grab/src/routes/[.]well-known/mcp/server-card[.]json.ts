import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/.well-known/mcp/server-card.json/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/.well-known/mcp/server-card.json")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: () => GET(),
    },
  },
});
