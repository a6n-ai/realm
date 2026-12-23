import { ArrowDownLeftIcon, ArrowUpRightIcon, ScaleIcon } from "lucide-react";
import { formatMoney } from "@foundry/commons";
import { SectionCard, StatGrid } from "@foundry/design-system";
import type { ledgerPageData } from "@/lib/payments/payments.page-data";
import { LedgerTable } from "./ledger-table";

export function LedgerView({ totals, ...table }: Awaited<ReturnType<typeof ledgerPageData>>) {
  return (
    <SectionCard title="Ledger" subtitle="Append-only money entries. Totals follow the filters.">
      <div className="grid gap-4">
        <StatGrid
          cols={3}
          items={[
            { label: "In", value: formatMoney(totals.credit, totals.currency), icon: ArrowDownLeftIcon },
            { label: "Out", value: formatMoney(totals.debit, totals.currency), icon: ArrowUpRightIcon },
            { label: "Net", value: formatMoney(totals.net, totals.currency), icon: ScaleIcon },
          ]}
        />
        <LedgerTable {...table} />
      </div>
    </SectionCard>
  );
}
