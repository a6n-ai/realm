import { SectionCard } from "@foundry/design-system";
import type { paymentsPageData } from "@/lib/payments/payments.page-data";
import { PaymentsTable } from "../payments-table";

export function PendingPaymentsView(data: Awaited<ReturnType<typeof paymentsPageData>>) {
  return (
    <SectionCard title="Pending verification" subtitle="Customers say they paid. Check the money arrived, then verify or reject.">
      <PaymentsTable {...data} canReview emptyMessage="Nothing waiting. Claimed payments show up here." />
    </SectionCard>
  );
}
