import { requirePagePermission } from "@/lib/auth/guards";
import { renewalCustomerPageData } from "@/lib/renewals/renewals.page-data";
import { CustomerRenewalsView } from "../record-views";

/** Renewals tab of the customer page. */
export default async function CustomerRenewalsTab({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requirePagePermission({ customer: ["read"], order: ["read"] });
  return <CustomerRenewalsView id={id} page={await renewalCustomerPageData(id)} />;
}
