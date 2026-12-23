import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/agents-md/route";
import { otherMethods } from "../lib/other-methods";

export const Route = createFileRoute("/agents-md")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: ({ request }) => GET(request),
    },
  },
});
