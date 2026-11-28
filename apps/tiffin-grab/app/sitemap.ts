import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { healthFaqsExist } from "@/lib/landing/faq-data";
import { reviewsConnected } from "@/lib/landing/reviews";
import { HEALTH_PAGES, healthOrigin, planTypeForHost, publicOrigin } from "@/lib/routing/apex";
import { PUBLIC_PAGES } from "@/lib/routing/public-pages";

// Per request: /reviews is listed only while Google Reviews is connected, and each host lists its own pages.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (planTypeForHost((await headers()).get("host")) === "healthy") {
    const origin = healthOrigin();
    const faqs = await healthFaqsExist();
    return PUBLIC_PAGES.filter((p) => HEALTH_PAGES.has(p.path) && (p.path !== "/faq" || faqs)).map((p) => ({ url: `${origin}${p.path}`, changeFrequency: p.changeFrequency, priority: p.priority }));
  }
  const reviews = await reviewsConnected("tiffingrab");
  const pages = PUBLIC_PAGES.filter((p) => p.only !== "reviews" || reviews);
  // Apex URLs only: /subscribe lives on app. (the apex 302s it), so it is left out.
  const base = publicOrigin();
  return pages.map((p) => ({ url: `${base}${p.path}`, changeFrequency: p.changeFrequency, priority: p.priority }));
}
