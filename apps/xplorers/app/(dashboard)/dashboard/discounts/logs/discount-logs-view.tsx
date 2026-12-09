import { SectionCard } from "@foundry/design-system";
import type { discountLogsPageData } from "@/lib/discounts/coupons.page-data";
import { DiscountLogs } from "./discount-logs";

export function DiscountLogsView({ rows, timeZone }: Awaited<ReturnType<typeof discountLogsPageData>>) {
  return (
    <SectionCard title="Discount log" subtitle="Every booking that got money off, newest first.">
      <DiscountLogs rows={rows} timeZone={timeZone} />
    </SectionCard>
  );
}
