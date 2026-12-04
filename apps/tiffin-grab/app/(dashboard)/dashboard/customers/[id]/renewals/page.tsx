import Link from "next/link";
import { RefreshCwIcon } from "lucide-react";
import { EmptyState } from "@/components/ds";
import { requirePagePermission } from "@/lib/auth/guards";
import { renewalCustomerPageData } from "@/lib/renewals/renewals.page-data";
import { RenewalActions, RenewalSections } from "../../../renewals/customers/[id]/renewal-body";

/** Renewals tab: the same view as Renewals → customer, inside the customer page. */
export default async function CustomerRenewalsTab({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requirePagePermission({ customer: ["read"], order: ["read"] });
  const page = await renewalCustomerPageData(id);
  if (!page) {
    return (
      <EmptyState
        icon={RefreshCwIcon}
        message="No plans yet. Renewals show once this customer has a plan."
        action={<Link href={`/dashboard/customers/${id}/orders`} className="text-sm font-medium underline-offset-2 hover:underline">See orders</Link>}
      />
    );
  }
  const { data, renewUrl, canGive, ...sections } = page;
  return (
    <>
      {/* Adjust coins already sits in the page header, so no second coins button here. */}
      <RenewalActions data={data} renewUrl={renewUrl} isAdmin={canGive} giveCoins={false} />
      <RenewalSections data={data} {...sections} />
    </>
  );
}
