import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { isAppHost } from "../lib/hosts";

export const Route = createFileRoute("/robots.txt")({
  server: {
    handlers: {
      GET: ({ request }) => {
        const rules = isAppHost(new URL(request.url).hostname)
          ? "Disallow: /"
          : `Allow: /\nSitemap: ${new URL("/sitemap.xml", env.PUBLIC_URL).href}`;
        return new Response(`User-agent: *\n${rules}\n`, { headers: { "content-type": "text/plain; charset=utf-8" } });
      },
    },
  },
});
