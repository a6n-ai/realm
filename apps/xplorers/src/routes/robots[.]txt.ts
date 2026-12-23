import { createFileRoute } from "@tanstack/react-router";
import robots from "@/app/robots";
import { robotsTxt } from "@/lib/seo/robots-txt";
import { otherMethods } from "../lib/other-methods";

export const Route = createFileRoute("/robots.txt")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: () => new Response(robotsTxt(robots()), { headers: { "content-type": "text/plain", "cache-control": "public, max-age=0, must-revalidate" } }),
    },
  },
});
