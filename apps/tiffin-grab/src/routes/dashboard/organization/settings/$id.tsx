import { createFileRoute } from "@tanstack/react-router";
import OrganizationError from "@/app/(dashboard)/dashboard/organization/error";
import Loading from "@/app/(dashboard)/dashboard/organization/settings/[id]/loading";
import { ClientView } from "@/app/(dashboard)/dashboard/organization/settings/[id]/client-view";
import { segmentFailed } from "../../../../components/segment-failed";
import { loadClient } from "../../../../lib/organization.fns";

export const Route = createFileRoute("/dashboard/organization/settings/$id")({
  loader: ({ params }) => loadClient({ data: params.id }),
  pendingComponent: Loading,
  errorComponent: segmentFailed(OrganizationError),
  component: function ClientPage() {
    const client = Route.useLoaderData();
    return <ClientView key={client.id} {...client} />;
  },
});
