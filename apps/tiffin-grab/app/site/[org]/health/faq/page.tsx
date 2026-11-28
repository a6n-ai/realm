import type { Metadata } from "next";
import { FaqView } from "@/components/landing/faq-view";
import { HEALTH_FAQS } from "@/components/landing/health/faqs";
import { Closing, PageHero } from "@/components/landing/health/sections";
import { HEALTH_BRAND_NAME } from "@/lib/brand";
import { pageMeta } from "@/lib/landing/meta";

export const metadata: Metadata = pageMeta(`FAQ: Delivery, Changes, Pricing | ${HEALTH_BRAND_NAME}`, "How HealthGrab works: delivery days, how long meals keep, macros, pausing, pricing and payment.", "/faq");
export const revalidate = 3600;
export const dynamic = "error";

// Health's own list, in code until the FAQ is stored per site (item 30): the saved list is TiffinGrab's.
export default function HealthFaqPage() {
  return (
    <div className="lp">
      <PageHero script="Questions," title="before you order." lede="Delivery days, how long meals keep, macros, pausing, pricing and payment." />
      <FaqView bare groups={[{ heading: "", items: HEALTH_FAQS }]} />
      <Closing />
    </div>
  );
}
