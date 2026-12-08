import { notFound } from "next/navigation";
import { requirePagePermission } from "@/lib/auth/guards";
import { renewalCustomerPageData } from "@/lib/renewals/renewals.page-data";
import { RenewalCustomerView } from "./renewal-customer-view";

export default async function CustomerRenewalPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePagePermission({ order: ["read"] });
  const page = await renewalCustomerPageData((await params).id);
  if (!page) notFound();
  return <RenewalCustomerView page={page} />;
}
