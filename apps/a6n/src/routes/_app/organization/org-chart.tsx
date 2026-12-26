import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { SettingsCard } from "@foundry/ui/admin/settings-card";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { OrgChartSkeleton } from "../../../components/page/skeletons";
import { OrgChart } from "../../../components/team/org-chart";
import { errorText } from "../../../lib/error-copy";
import { orgChartFn } from "../../../lib/team/team.fns";

export const Route = createFileRoute("/_app/organization/org-chart")({
  loader: () => orgChartFn(),
  pendingComponent: OrgChartSkeleton,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: OrgChartPage,
});

function OrgChartPage() {
  const people = Route.useLoaderData();
  if (!people) return <DeniedState />;
  return (
    <div className="px-4 pb-8">
      <SettingsCard title="Org chart" description="Who reports to whom, with each person's teams. Set reporting lines from Members.">
        <OrgChart people={people} />
      </SettingsCard>
    </div>
  );
}
