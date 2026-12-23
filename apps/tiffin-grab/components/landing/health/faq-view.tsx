import { FaqView } from "@/components/landing/faq-view";
import { Closing, PageHero } from "@/components/landing/health/sections";
import type { FaqGroup } from "@/lib/landing/faq-list";

export function HealthFaqView({ groups, origin }: { groups: FaqGroup[]; origin?: string }) {
  return (
    <div className="lp">
      <PageHero script="Questions," title="before you order." lede="Delivery days, how long meals keep, macros, pausing, pricing and payment." />
      <FaqView bare groups={groups} origin={origin} />
      <Closing />
    </div>
  );
}
