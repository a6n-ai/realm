import { createFileRoute } from "@tanstack/react-router";
import { CustomerRenewalsView } from "@/app/(dashboard)/dashboard/customers/[id]/record-views";
import Loading from "@/app/(dashboard)/dashboard/customers/[id]/renewals/loading";
import { loadCustomerRenewalsTab } from "../../../../lib/customer-record.fns";

export const Route = createFileRoute("/dashboard/customers/$id/renewals")({
  loader: ({ params }) => loadCustomerRenewalsTab({ data: params.id }),
  pendingComponent: Loading,
  component: function Renewals() {
    return <CustomerRenewalsView id={Route.useParams().id} page={Route.useLoaderData()} />;
  },
});
