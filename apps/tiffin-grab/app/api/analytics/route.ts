import { gaScript } from "@foundry/google-analytics";
import { parseSite } from "@/lib/brand";
import { metaPixelBootstrap } from "@/lib/meta/pixel-bootstrap";
import { forSite as gaForSite } from "@/lib/services/google-analytics/config";
import { forSite as pixelForSite } from "@/lib/services/meta-pixel/config";

// Tracking bootstrap served at runtime so IDs change without a rebuild: GA and Meta Pixel
// from their Settings pages (the main site's GA falls back to SSM GA_MEASUREMENT_ID until its plugin is installed).
// NEXT_PUBLIC_* would be baked in at `next build`. ?site= picks the site's own IDs; a site with none gets no tags.
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const site = parseSite(new URL(request.url).searchParams);
  const googleAnalytics = gaForSite(site);
  const [ga, pixel] = await Promise.all([googleAnalytics.getConfig().catch(() => null), pixelForSite(site).getConfig().catch(() => null)]);
  const body =
    gaScript(ga ? googleAnalytics.effectiveMeasurementId(ga) : googleAnalytics.legacyMeasurementId()) +
    metaPixelBootstrap(pixel?.installed ? pixel.pixelId : null);
  return new Response(body, {
    headers: {
      "content-type": "application/javascript; charset=utf-8",
      // Short: a pixel ID saved in Settings should reach browsers within minutes. The URL carries the site, so entries never mix.
      "cache-control": "public, max-age=300",
    },
  });
}
