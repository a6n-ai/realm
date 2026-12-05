import { Suspense } from "react";
import { PageShell } from "@/components/ds";
import { customerHeaderData, customerHiddenTabs } from "@/lib/customers/customer-record.page-data";
import { CustomerTabs } from "./customer-tabs";
import { loadCustomer } from "./data";
import { CustomerHeaderSkeleton, CustomerHeaderView } from "./record-views";

// One customer, split into tabs (each its own URL) instead of one long page. The header,
// stats and tab bar stay put while a tab loads.
export default async function CustomerLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const [{ id }, hidden] = await Promise.all([params, customerHiddenTabs()]);
  return (
    <PageShell>
      <Suspense fallback={<CustomerHeaderSkeleton />}>
        <CustomerHeader id={id} />
      </Suspense>
      <CustomerTabs customerPublicId={id} hidden={hidden} />
      {children}
    </PageShell>
  );
}

async function CustomerHeader({ id }: { id: string }) {
  const { profile } = await loadCustomer(id);
  return <CustomerHeaderView data={await customerHeaderData(profile)} />;
}
