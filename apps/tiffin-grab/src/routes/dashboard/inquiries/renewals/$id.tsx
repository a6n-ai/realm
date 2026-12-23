import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/renewals/customers/[id]/loading";
import { RenewalCustomerView } from "@/app/(dashboard)/dashboard/renewals/customers/[id]/renewal-customer-view";
import { loadRenewalCustomer } from "../../../../lib/renewals.fns";

export const Route = createFileRoute("/dashboard/inquiries/renewals/$id")({
  loader: ({ params }) => loadRenewalCustomer({ data: params.id }),
  pendingComponent: Loading,
  component: function RenewalCustomerPage() {
    const page = Route.useLoaderData();
    return <RenewalCustomerView key={page.data.customer.publicId} page={page} />;
  },
});
