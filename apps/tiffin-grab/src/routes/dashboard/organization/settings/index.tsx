import { createFileRoute } from "@tanstack/react-router";
import OrganizationError from "@/app/(dashboard)/dashboard/organization/error";
import Loading from "@/app/(dashboard)/dashboard/organization/settings/(index)/loading";
import { ClientsView } from "@/app/(dashboard)/dashboard/organization/settings/clients-view";
import { segmentFailed } from "../../../../components/segment-failed";
import { loadClients } from "../../../../lib/organization.fns";

export const Route = createFileRoute("/dashboard/organization/settings/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ sort: search.sort, dir: search.dir }),
  loader: ({ deps }) => loadClients({ data: deps }),
  pendingComponent: Loading,
  errorComponent: segmentFailed(OrganizationError),
  component: function ClientsPage() {
    return <ClientsView {...Route.useLoaderData()} />;
  },
});
