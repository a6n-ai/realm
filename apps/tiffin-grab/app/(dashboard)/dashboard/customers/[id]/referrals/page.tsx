import { requirePagePermission } from "@/lib/auth/guards";
import { customerReferrals } from "@/lib/customers/customer-tabs.page-data";
import { loadCustomer } from "../data";
import { CustomerReferralsView } from "../tab-views";

export default async function CustomerReferralsPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePagePermission({ customer: ["read"] });
  const { profile } = await loadCustomer((await params).id);
  return <CustomerReferralsView data={await customerReferrals(profile)} />;
}
