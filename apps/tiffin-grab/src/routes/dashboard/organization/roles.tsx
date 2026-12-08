import { createFileRoute } from "@tanstack/react-router";
import OrganizationError from "@/app/(dashboard)/dashboard/organization/error";
import Loading from "@/app/(dashboard)/dashboard/organization/roles/loading";
import { RolesView } from "@/app/(dashboard)/dashboard/organization/roles/roles-view";
import { segmentFailed } from "../../../components/segment-failed";
import { loadRoles } from "../../../lib/organization.fns";

export const Route = createFileRoute("/dashboard/organization/roles")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loader: () => loadRoles(),
  pendingComponent: Loading,
  errorComponent: segmentFailed(OrganizationError),
  component: function RolesPage() {
    return <RolesView selected={Route.useSearch().role} {...Route.useLoaderData()} />;
  },
});
