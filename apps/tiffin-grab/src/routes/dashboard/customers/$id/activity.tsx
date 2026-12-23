import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/customers/[id]/activity/loading";
import { CustomerActivityView } from "@/app/(dashboard)/dashboard/customers/[id]/tab-views";
import { loadCustomerActivityTab } from "../../../../lib/customer-record.fns";

export const Route = createFileRoute("/dashboard/customers/$id/activity")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loader: ({ params }) => loadCustomerActivityTab({ data: params.id }),
  pendingComponent: Loading,
  component: function Activity() {
    return <CustomerActivityView rows={Route.useLoaderData()} />;
  },
});
