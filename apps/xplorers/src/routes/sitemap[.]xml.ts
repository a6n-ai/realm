import { createFileRoute } from "@tanstack/react-router";
import sitemap from "@/app/sitemap";
import { sitemapXml } from "@/lib/seo/sitemap-xml";
import { otherMethods } from "../lib/other-methods";

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: () => new Response(sitemapXml(sitemap()), { headers: { "content-type": "application/xml", "cache-control": "public, max-age=0, must-revalidate" } }),
    },
  },
});
