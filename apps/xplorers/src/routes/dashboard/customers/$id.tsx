import { createFileRoute } from "@tanstack/react-router";
import { PageShell, SectionCard, SkeletonPageHeader, SkeletonTable } from "@foundry/design-system";
import { CustomerView } from "@/app/(dashboard)/dashboard/customers/[id]/customer-view";
import { loadCustomer } from "../../../lib/customers.fns";

export const Route = createFileRoute("/dashboard/customers/$id")({
  loader: ({ params }) => loadCustomer({ data: params.id }),
  pendingComponent: () => (
    <PageShell>
      <SkeletonPageHeader />
      <SectionCard title="Profile">
        <SkeletonTable columns={4} />
      </SectionCard>
    </PageShell>
  ),
  component: function CustomerPage() {
    return <CustomerView {...Route.useLoaderData()} />;
  },
});
