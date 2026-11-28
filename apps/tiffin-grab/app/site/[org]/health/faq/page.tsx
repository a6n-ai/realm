import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FaqView } from "@/components/landing/faq-view";
import { Closing, PageHero } from "@/components/landing/health/sections";
import { HEALTH_BRAND_NAME } from "@/lib/brand";
import { loadFaqGroups } from "@/lib/landing/faq-data";
import { pageMeta } from "@/lib/landing/meta";
import { siteOrgId } from "@/lib/tenant/site-org";

export const metadata: Metadata = pageMeta(`FAQ: Delivery, Changes, Pricing | ${HEALTH_BRAND_NAME}`, "How HealthGrab works: delivery days, how long meals keep, macros, pausing, pricing and payment.", "/faq");
export const revalidate = 3600;
export const dynamic = "error";

// No saved HealthGrab questions, no page.
export default async function HealthFaqPage({ params }: { params: Promise<{ org: string }> }) {
  const saved = await loadFaqGroups(await siteOrgId((await params).org), "healthgrab");
  if (saved.length === 0) notFound();
  return (
    <div className="lp">
      <PageHero script="Questions," title="before you order." lede="Delivery days, how long meals keep, macros, pausing, pricing and payment." />
      <FaqView bare groups={saved} />
      <Closing />
    </div>
  );
}
