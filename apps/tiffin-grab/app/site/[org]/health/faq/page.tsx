import type { Metadata } from "next";
import { FaqView } from "@/components/landing/faq-view";
import { HEALTH_FAQS } from "@/components/landing/health/faqs";
import { Closing, PageHero } from "@/components/landing/health/sections";
import { HEALTH_BRAND_NAME } from "@/lib/brand";
import { loadFaqGroups } from "@/lib/landing/faq-data";
import { pageMeta } from "@/lib/landing/meta";
import { siteOrgId } from "@/lib/tenant/site-org";

export const metadata: Metadata = pageMeta(`FAQ: Delivery, Changes, Pricing | ${HEALTH_BRAND_NAME}`, "How HealthGrab works: delivery days, how long meals keep, macros, pausing, pricing and payment.", "/faq");
export const revalidate = 3600;
export const dynamic = "error";

// The saved HealthGrab list when there is one; until questions are saved, Health's own list in code.
export default async function HealthFaqPage({ params }: { params: Promise<{ org: string }> }) {
  const saved = await loadFaqGroups(await siteOrgId((await params).org), "healthgrab");
  return (
    <div className="lp">
      <PageHero script="Questions," title="before you order." lede="Delivery days, how long meals keep, macros, pausing, pricing and payment." />
      <FaqView bare groups={saved.length > 0 ? saved : [{ heading: "", items: HEALTH_FAQS }]} />
      <Closing />
    </div>
  );
}
