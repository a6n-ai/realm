import { createFileRoute } from "@tanstack/react-router";
import { UsersIcon } from "lucide-react";
import { LoadingView } from "@/app/(dashboard)/dashboard/loading-view";
import { CustomerView } from "@/app/(dashboard)/dashboard/customers/[id]/customer-view";
import { loadCustomer } from "../../../lib/customers.fns";

export const Route = createFileRoute("/dashboard/customers/$id")({
  loader: ({ params }) => loadCustomer({ data: params.id }),
  pendingComponent: () => <LoadingView icon={UsersIcon} title="Customer" layout="detail" />,
  component: function CustomerPage() {
    return <CustomerView {...Route.useLoaderData()} />;
  },
});
