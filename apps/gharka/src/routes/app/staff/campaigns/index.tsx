import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Button } from "@foundry/ui/admin/button";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { CampaignList } from "../../../../components/campaigns/campaign-list";
import { NotSetUp } from "../../../../components/campaigns/not-set-up";
import { ListToolbar } from "../../../../components/page/list-toolbar";
import { listSearch } from "../../../../components/page/paging";
import { PageHeader } from "../../../../components/shell/page-header";
import { CAMPAIGN_STATUSES } from "../../../../lib/campaigns/filter";
import { campaignsFn } from "../../../../lib/campaigns/campaigns.fns";
import { errorText } from "../../../../lib/error-copy";

type Search = { q?: string; page?: number; audience?: string; status?: string };
const crumbs = [{ label: "Campaigns" }];
const RARER = ["sending", "paused", "cancelled"];
const STATUSES = CAMPAIGN_STATUSES.map((s) => ({ value: s, label: s[0]!.toUpperCase() + s.slice(1) }));
const VIEWS = {
  param: "status",
  label: "Campaign status",
  options: [{ value: "all", label: "All" }, ...STATUSES.filter((s) => !RARER.includes(s.value))],
  more: STATUSES.filter((s) => RARER.includes(s.value)),
};

export const Route = createFileRoute("/app/staff/campaigns/")({
  validateSearch: (s: Record<string, unknown>): Search => ({ ...listSearch(s, "audience"), status: CAMPAIGN_STATUSES.find((t) => t === s.status) }),
  // Only what Relay filters on; pages and the audience filter work on the rows already here.
  loaderDeps: ({ search }) => ({ q: search.q, status: search.status }),
  loader: ({ deps }) => campaignsFn({ data: { q: deps.q, status: deps.status } }),
  pendingComponent: () => (
    <>
      <PageHeader title="Campaigns" crumbs={crumbs} />
      <ListToolbar placeholder="Search campaigns" views={VIEWS} />
      <PageLoading layout="list" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: CampaignsPage,
});

const AUDIENCE_FACET = { key: "audience", label: "Audience", options: [{ value: "hook", label: "Active customers" }, { value: "lists", label: "Mailing lists" }] };

function CampaignsPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  if (!data) return <DeniedState />;
  if (!data.setUp)
    return (
      <>
        <PageHeader title="Campaigns" crumbs={crumbs} />
        <NotSetUp />
      </>
    );
  const add = data.canWrite ? (
    <Button render={<Link to="/app/staff/campaigns/new" />} prefix={<PlusIcon />}>
      New campaign
    </Button>
  ) : null;
  return (
    <>
      <PageHeader title="Campaigns" crumbs={crumbs} actions={add} />
      <ListToolbar placeholder="Search campaigns" views={VIEWS} facets={[AUDIENCE_FACET]} />
      <CampaignList rows={data.rows} more={data.more} query={search} />
    </>
  );
}
