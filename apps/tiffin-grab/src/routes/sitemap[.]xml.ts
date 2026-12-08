import { createFileRoute } from "@tanstack/react-router";
import sitemap from "@/app/sitemap";
import { sitemapXml } from "@/lib/landing/sitemap-xml";
import { otherMethods } from "../lib/other-methods";

// The headers Next gives its metadata route.
const HEADERS = { "content-type": "application/xml", "cache-control": "public, max-age=0, must-revalidate" };

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: async () => new Response(sitemapXml(await sitemap()), { headers: HEADERS }),
    },
  },
});
