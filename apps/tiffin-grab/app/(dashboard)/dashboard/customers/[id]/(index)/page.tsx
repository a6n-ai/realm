import { requirePagePermission } from "@/lib/auth/guards";
import { customerOverviewData } from "@/lib/customers/customer-record.page-data";
import { loadCustomer } from "../data";
import { CustomerOverviewView } from "../record-views";

export default async function CustomerOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePagePermission({ customer: ["read"] });
  const { id } = await params;
  // The customer:read check runs first, so a denied viewer never reaches the address query.
  const { profile } = await loadCustomer(id);
  return <CustomerOverviewView data={await customerOverviewData(profile)} />;
}
