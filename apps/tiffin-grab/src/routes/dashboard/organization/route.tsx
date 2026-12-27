import { PageLoading } from "@foundry/navigation/page-loading";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { OrganizationFrame } from "@/app/(dashboard)/dashboard/organization/organization-frame";
import { loadOrganizationFrame } from "../../../lib/organization.fns";

export const Route = createFileRoute("/dashboard/organization")({
  loader: () => loadOrganizationFrame(),
  pendingComponent: () => (
    <OrganizationFrame canReadRoles={false}>
      <PageLoading layout="list" />
    </OrganizationFrame>
  ),
  component: function OrganizationLayout() {
    return (
      <OrganizationFrame {...Route.useLoaderData()}>
        <Outlet />
      </OrganizationFrame>
    );
  },
});
