import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/robots.txt/route";
import { otherMethods } from "../lib/other-methods";

export const Route = createFileRoute("/robots.txt")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: ({ request }) => GET(request),
    },
  },
});
