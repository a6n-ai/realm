import { createFileRoute } from "@tanstack/react-router";
import { LoadingView } from "@/app/(dashboard)/dashboard/loading-view";
import { UsersIcon } from "lucide-react";
import { CustomersView } from "@/app/(dashboard)/dashboard/customers/customers-view";
import { listSearch } from "@/lib/list-search";
import { loadCustomers } from "../../../lib/customers.fns";

const search = listSearch("status");

export const Route = createFileRoute("/dashboard/customers/")({
  validateSearch: search,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadCustomers({ data: deps }),
  pendingComponent: () => <LoadingView icon={UsersIcon} title="Customers" subtitle="People who book classes and sign in at /me." layout="list" toolbar columns={5} />,
  component: function CustomersPage() {
    return <CustomersView {...Route.useLoaderData()} />;
  },
});
