import { createFileRoute, Await } from "@tanstack/react-router";
import ErrorScreen from "@/app/(dashboard)/dashboard/error";
import { OverviewView, type WaitFor } from "@/app/(dashboard)/dashboard/_overview/overview-view";
import { PageHeader, PageShell } from "@/components/ds";
import { PageLoading } from "@foundry/navigation/page-loading";
import { LayoutDashboardIcon } from "lucide-react";
import { segmentFailed } from "../../components/segment-failed";
import { loadOverview } from "../../lib/overview.fns";

const wait: WaitFor = (value, view) => <Await promise={value}>{view}</Await>;

export const Route = createFileRoute("/dashboard/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ type: search.type, week: search.week }),
  preload: false,
  loader: ({ deps }) => loadOverview({ data: deps }),
  pendingComponent: () => (
    <PageShell>
      <PageLoading header={<PageHeader icon={LayoutDashboardIcon} title="Overview" />} layout="list" stats={4} columns={5} />
    </PageShell>
  ),
  errorComponent: segmentFailed(ErrorScreen),
  component: function OverviewRoute() {
    return <OverviewView page={Route.useLoaderData()} wait={wait} />;
  },
});
