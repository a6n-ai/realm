import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/customers/[id]/addresses/loading";
import { CustomerAddresses } from "@/app/(dashboard)/dashboard/customers/[id]/customer-addresses";
import { loadCustomerAddressBook } from "../../../../lib/customer-record.fns";

export const Route = createFileRoute("/dashboard/customers/$id/addresses")({
  loader: ({ params }) => loadCustomerAddressBook({ data: params.id }),
  pendingComponent: Loading,
  component: function Addresses() {
    return <CustomerAddresses customerPublicId={Route.useParams().id} initial={Route.useLoaderData()} />;
  },
});
