import type { Metadata } from "next";
import { AboutPageView } from "@/components/landing/about-page-view";
import { aboutPageData } from "@/lib/landing/about.page-data";
import { pageMetaOf } from "@/lib/landing/meta";
import { BRAND_PAGES } from "@/lib/landing/page-text";
// .lp-band (the closing call to action) lives with the pricing styles.
import "@/components/landing/styles/pricing.css";

export const metadata: Metadata = pageMetaOf(BRAND_PAGES.about);
export const revalidate = 3600;
export const dynamic = "error";

export default async function AboutPage() {
  return <AboutPageView {...await aboutPageData()} />;
}
