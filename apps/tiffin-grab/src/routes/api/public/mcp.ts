import { createFileRoute } from "@tanstack/react-router";
import { GET, POST, DELETE, OPTIONS } from "@/app/api/public/mcp/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/public/mcp")({
  server: {
    handlers: {
      ANY: otherMethods("GET", "POST", "DELETE", "OPTIONS"),
      GET: () => GET(),
      POST: ({ request }) => POST(request),
      DELETE: () => DELETE(),
      OPTIONS: () => OPTIONS(),
    },
  },
});
