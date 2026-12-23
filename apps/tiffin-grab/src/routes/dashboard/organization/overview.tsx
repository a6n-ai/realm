import { createFileRoute } from "@tanstack/react-router";
import OrganizationError from "@/app/(dashboard)/dashboard/organization/error";
import Loading from "@/app/(dashboard)/dashboard/organization/overview/loading";
import { OverviewView } from "@/app/(dashboard)/dashboard/organization/overview/overview-view";
import { segmentFailed } from "../../../components/segment-failed";
import { loadOrganizationOverview } from "../../../lib/organization.fns";

export const Route = createFileRoute("/dashboard/organization/overview")({
  loader: () => loadOrganizationOverview(),
  pendingComponent: Loading,
  errorComponent: segmentFailed(OrganizationError),
  component: function OverviewPage() {
    return <OverviewView {...Route.useLoaderData()} />;
  },
});
