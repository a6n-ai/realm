import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/customers/[id]/referrals/loading";
import { CustomerReferralsView } from "@/app/(dashboard)/dashboard/customers/[id]/tab-views";
import { loadCustomerReferralsTab } from "../../../../lib/customer-record.fns";

export const Route = createFileRoute("/dashboard/customers/$id/referrals")({
  loader: ({ params }) => loadCustomerReferralsTab({ data: params.id }),
  pendingComponent: Loading,
  component: function Referrals() {
    return <CustomerReferralsView data={Route.useLoaderData()} />;
  },
});
