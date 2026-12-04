import { requirePagePermission } from "@/lib/auth/guards";
import { customerAddresses } from "@/lib/customers/customer-record.page-data";
import { CustomerAddresses } from "../customer-addresses";
import { loadCustomer } from "../data";

/** Addresses tab: the saved address book; the default one is where live plans deliver. */
export default async function CustomerAddressesPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePagePermission({ customer: ["read"] });
  const { id } = await params;
  // Same staff gate and not-found as the other tabs.
  await loadCustomer(id);
  return <CustomerAddresses customerPublicId={id} initial={await customerAddresses(id)} />;
}
