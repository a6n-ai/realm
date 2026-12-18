import type { Sitemap } from "@/lib/web/metadata";
import { headers } from "@/lib/web/headers";
import { healthFaqsExist } from "@/lib/wire/public-site.d1";
import { reviewsConnected } from "@/lib/wire/public-site.d1";
import { HEALTH_PAGES, healthOrigin, planTypeForHost, publicOrigin, sizePath } from "@/lib/routing/apex";
import { PUBLIC_PAGES } from "@/lib/routing/public-pages";
import { loadCatalogSnapshot } from "@/lib/wire/public-site.d1";
import { listedSizes } from "@/lib/google/merchant/products";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { TEMPLATES } from "@/lib/catalog/templates";

// Per request: /reviews is listed only while Google Reviews is connected, and each host lists its own pages.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<Sitemap> {
  if (TEMPLATES[planTypeForHost((await headers()).get("host"))].hostPrefix !== null) {
    const origin = healthOrigin();
    const faqs = await healthFaqsExist();
    return PUBLIC_PAGES.filter((p) => HEALTH_PAGES.has(p.path) && (p.path !== "/faq" || faqs)).map((p) => ({ url: `${origin}${p.path}`, changeFrequency: p.changeFrequency, priority: p.priority }));
  }
  const reviews = await reviewsConnected("tiffingrab");
  const pages = PUBLIC_PAGES.filter((p) => p.only !== "reviews" || reviews);
  // Apex URLs only: /subscribe lives on app. (the apex 302s it), so it is left out.
  const base = publicOrigin();
  const [catalog, trial] = await Promise.all([loadCatalogSnapshot(), getTrialSettings()]);
  return [
    ...pages.map((p) => ({ url: `${base}${p.path}`, changeFrequency: p.changeFrequency, priority: p.priority })),
    ...listedSizes(catalog, trial).map((s) => ({ url: `${base}${sizePath(s.key)}`, changeFrequency: "weekly" as const, priority: 0.7 })),
  ];
}
