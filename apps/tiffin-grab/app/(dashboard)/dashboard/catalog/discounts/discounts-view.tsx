import type { Bound } from "@/lib/runtime/bound";
import type { ReactNode } from "react";
import { TicketPercentIcon } from "lucide-react";
import { PageHeader, PageShell, SectionCard } from "@/components/ds";
import type { discountsPageData } from "@/lib/catalog/catalog-rules.page-data.d1";
import { GroupedResourceTabs } from "../grouped-resource-tabs";
import { AllDiscountsTable } from "./all-discounts-table";
import { WaiversTable } from "./waivers-table";

export function DiscountsView({ cap, all }: { cap: ReactNode; all: ReactNode }) {
  return (
    <PageShell>
      <PageHeader icon={TicketPercentIcon} title="Discounts" />
      <SectionCard title="Discount cap">{cap}</SectionCard>
      <SectionCard title="All discounts" subtitle="Discounts take money off the food; waivers remove fees or cover the tax.">
        {all}
      </SectionCard>
    </PageShell>
  );
}

export function DiscountTabs({ rows, options, moreCoupons, waivers, strategies, categories, now }: Awaited<ReturnType<Bound<typeof discountsPageData>>>) {
  return (
    <GroupedResourceTabs
      tabs={[
        { value: "discounts", label: "Discounts", content: <AllDiscountsTable rows={rows} options={options} moreCoupons={moreCoupons} /> },
        { value: "waivers", label: "Waivers", content: <WaiversTable waivers={waivers} strategies={strategies} categories={categories} now={now} /> },
      ]}
    />
  );
}
