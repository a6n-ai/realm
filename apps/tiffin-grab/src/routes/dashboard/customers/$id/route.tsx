import { createFileRoute, Outlet } from "@tanstack/react-router";
import { CustomerTabs } from "@/app/(dashboard)/dashboard/customers/[id]/customer-tabs";
import { CustomerHeaderSkeleton, CustomerHeaderView } from "@/app/(dashboard)/dashboard/customers/[id]/record-views";
import { PageShell } from "@/components/ds";
import { loadCustomerFrame } from "../../../../lib/customer-record.fns";

export const Route = createFileRoute("/dashboard/customers/$id")({
  loader: ({ params }) => loadCustomerFrame({ data: params.id }),
  pendingComponent: () => (
    <PageShell>
      <CustomerHeaderSkeleton />
    </PageShell>
  ),
  component: function CustomerLayout() {
    const { header, hidden } = Route.useLoaderData();
    return (
      // Keyed: another customer is this same route, and an open dialog must not follow.
      <PageShell key={header.publicId}>
        <CustomerHeaderView data={header} />
        <CustomerTabs customerPublicId={header.publicId} hidden={hidden} />
        <Outlet />
      </PageShell>
    );
  },
});
