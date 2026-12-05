import { requirePagePermission } from "@/lib/auth/guards";
import { customerActivity } from "@/lib/customers/customer-tabs.page-data";
import { loadCustomer } from "../data";
import { CustomerActivityView } from "../tab-views";

/** Activity tab of the customer page. */
export default async function CustomerActivityPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePagePermission({ customer: ["read"] });
  const { profile } = await loadCustomer((await params).id);
  return <CustomerActivityView rows={await customerActivity(profile)} />;
}
