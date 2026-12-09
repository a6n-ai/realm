import { BanIcon, CalendarIcon, CircleDollarSignIcon, HourglassIcon } from "lucide-react";
import { formatMoney } from "@foundry/commons";
import { SectionCard, StatGrid } from "@foundry/design-system";
import type { paymentsPageData } from "@/lib/payments/payments.page-data";
import { PaymentsTable } from "../payments-table";

export function AllPaymentsView({ stats, currency, ...table }: Awaited<ReturnType<typeof paymentsPageData>>) {
  return (
    <div className="grid gap-6">
      {stats ? (
        <StatGrid
          cols={4}
          items={[
            { label: "Paid", value: formatMoney(Number(stats.paidTotal), currency), icon: CircleDollarSignIcon },
            { label: "Pending", value: String(stats.pending), icon: HourglassIcon },
            { label: "Rejected", value: String(stats.rejected), icon: BanIcon },
            { label: "This week", value: String(stats.thisWeek), icon: CalendarIcon },
          ]}
        />
      ) : null}
      <SectionCard title="All payments">
        <PaymentsTable {...table} canReview emptyMessage="No payments yet. Activate Payments and enable a method to collect booking fees." />
      </SectionCard>
    </div>
  );
}
