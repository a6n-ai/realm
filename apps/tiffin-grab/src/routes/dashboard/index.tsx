import { createFileRoute, Await } from "@tanstack/react-router";
import ErrorScreen from "@/app/(dashboard)/dashboard/error";
import { OverviewView, type WaitFor } from "@/app/(dashboard)/dashboard/_overview/overview-view";
import { PageSkeleton } from "@/components/ds";
import { segmentFailed } from "../../components/segment-failed";
import { loadOverview } from "../../lib/overview.fns";

const wait: WaitFor = (value, view) => <Await promise={value}>{view}</Await>;

export const Route = createFileRoute("/dashboard/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ type: search.type, week: search.week }),
  preload: false,
  loader: ({ deps }) => loadOverview({ data: deps }),
  // Matches Next, whose own Suspense shows this instead of loading.tsx.
  pendingComponent: () => <PageSkeleton variant="table" stats={4} columns={5} action={false} />,
  errorComponent: segmentFailed(ErrorScreen),
  component: function OverviewRoute() {
    return <OverviewView page={Route.useLoaderData()} wait={wait} />;
  },
});
