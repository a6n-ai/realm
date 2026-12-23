import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { publicDishes, publicPlans } from "../lib/catalog/public";
import { createCoinService } from "../lib/coins/service";
import { depsFor } from "../lib/deps";
import { isAppHost } from "../lib/hosts";
import { PUBLIC_PATHS } from "../lib/site";
import { siteOrgId } from "../lib/site-org";

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (isAppHost(new URL(request.url).hostname)) return new Response("Not found", { status: 404 });
        const db = depsFor(env).db;
        const org = await siteOrgId(db);
        const [plans, dishes] = org ? await Promise.all([publicPlans(db, org), publicDishes(db, org)]) : [[], []];
        const offer = org ? await createCoinService(db, org).offer() : null;
        const paths = [...PUBLIC_PATHS, ...(offer ? ["/refer"] : []), ...plans.map((p) => `/plans/${p.key}`), ...dishes.map((d) => `/dishes/${d.slug}`)];
        const urls = paths.map((path) => `<url><loc>${new URL(path, env.PUBLIC_URL).href}</loc></url>`).join("");
        return new Response(
          `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`,
          { headers: { "content-type": "application/xml; charset=utf-8" } },
        );
      },
    },
  },
});
