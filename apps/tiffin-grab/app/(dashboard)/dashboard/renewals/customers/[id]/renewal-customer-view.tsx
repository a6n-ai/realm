import { RefreshCwIcon } from "lucide-react";
import { PageHeader, PageShell } from "@/components/ds";
import type { renewalCustomerPageDataD1 as renewalCustomerPageData } from "@/lib/renewals/renewals.page-data.d1";
import { RenewalActions, RenewalSections } from "./renewal-body";

export function RenewalCustomerView({ page }: { page: NonNullable<Awaited<ReturnType<typeof renewalCustomerPageData>>> }) {
  const { data, renewUrl, canGive, ...sections } = page;
  const { customer } = data;
  return (
    <PageShell>
      <PageHeader
        icon={RefreshCwIcon}
        title={customer.name || "Unnamed customer"}
        subtitle={[customer.phone, customer.email].filter(Boolean).join(" · ") || undefined}
        actions={<RenewalActions data={data} renewUrl={renewUrl} isAdmin={canGive} />}
      />
      <RenewalSections data={data} {...sections} />
    </PageShell>
  );
}
