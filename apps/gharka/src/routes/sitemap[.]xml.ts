import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { isAppHost } from "../lib/hosts";
import { PUBLIC_PATHS } from "../lib/site";

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: ({ request }) => {
        if (isAppHost(new URL(request.url).hostname)) return new Response("Not found", { status: 404 });
        const urls = PUBLIC_PATHS.map((path) => `<url><loc>${new URL(path, env.PUBLIC_URL).href}</loc></url>`).join("");
        return new Response(
          `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`,
          { headers: { "content-type": "application/xml; charset=utf-8" } },
        );
      },
    },
  },
});
