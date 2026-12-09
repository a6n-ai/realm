import { TagIcon } from "lucide-react";
import { PageHeader, SectionCard } from "@foundry/design-system";
import type { PriceTable } from "@/lib/pricing/types";
import { PricingForm } from "./pricing-form";

export function PricingView({ prices, currency }: { prices: PriceTable; currency: string }) {
  return (
    <div className="grid gap-6">
      <PageHeader icon={TagIcon} title="Pricing" subtitle="Default per-child prices that classes inherit unless they override them." />
      <SectionCard title={`Default prices (${currency})`}>
        <PricingForm initial={prices} />
      </SectionCard>
    </div>
  );
}
