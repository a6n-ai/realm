import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/customers/[id]/(index)/loading";
import { CustomerOverviewView } from "@/app/(dashboard)/dashboard/customers/[id]/record-views";
import { loadCustomerOverview } from "../../../../lib/customer-record.fns";

export const Route = createFileRoute("/dashboard/customers/$id/")({
  loader: ({ params }) => loadCustomerOverview({ data: params.id }),
  pendingComponent: Loading,
  component: function CustomerOverview() {
    return <CustomerOverviewView data={Route.useLoaderData()} />;
  },
});
