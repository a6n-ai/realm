import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, PageShell, SectionCard } from "@foundry/design-system";
import { UsersIcon } from "lucide-react";
import { CustomersListSkeleton } from "@/app/(dashboard)/dashboard/customers/customers-list";
import { CustomersView } from "@/app/(dashboard)/dashboard/customers/customers-view";
import { listSearch } from "@/lib/list-search";
import { loadCustomers } from "../../../lib/customers.fns";

const search = listSearch("status");

export const Route = createFileRoute("/dashboard/customers/")({
  validateSearch: search,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadCustomers({ data: deps }),
  pendingComponent: () => (
    <PageShell>
      <PageHeader icon={UsersIcon} title="Customers" subtitle="People who book classes and sign in at /me." />
      <SectionCard title="All customers">
        <CustomersListSkeleton />
      </SectionCard>
    </PageShell>
  ),
  component: function CustomersPage() {
    return <CustomersView {...Route.useLoaderData()} />;
  },
});
