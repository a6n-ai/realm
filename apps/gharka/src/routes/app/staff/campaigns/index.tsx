import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { SearchTabs } from "@foundry/ui/admin/search-tabs";
import { SearchInput, Toolbar } from "@foundry/ui/admin/toolbar";
import { useUrlFilter } from "@foundry/ui/admin/use-url-filter";
import { Button } from "@foundry/ui/admin/button";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { CampaignList } from "../../../../components/campaigns/campaign-list";
import { NotSetUp } from "../../../../components/campaigns/not-set-up";
import { PageHeader } from "../../../../components/shell/page-header";
import { CAMPAIGN_STATUSES } from "../../../../lib/campaigns/filter";
import { campaignsFn } from "../../../../lib/campaigns/campaigns.fns";
import { errorText } from "../../../../lib/error-copy";

type Search = { status?: string; q?: string };
const crumbs = [{ label: "Campaigns" }];
const TABS = [{ value: "all", label: "All" }, ...CAMPAIGN_STATUSES.map((s) => ({ value: s, label: s[0]!.toUpperCase() + s.slice(1) }))];

export const Route = createFileRoute("/app/staff/campaigns/")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    status: CAMPAIGN_STATUSES.find((t) => t === s.status),
    q: typeof s.q === "string" && s.q ? s.q.slice(0, 100) : undefined,
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => campaignsFn({ data: { q: deps.q, status: deps.status } }),
  pendingComponent: () => (
    <>
      <PageHeader title="Campaigns" crumbs={crumbs} />
      <CampaignsHead />
      <ListSkeleton />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: CampaignsPage,
});

// Also what shows while the list loads, so tabs and search never leave the page.
function CampaignsHead() {
  const [q, setQ] = useUrlFilter("q");
  return (
    <>
      <SearchTabs param="status" tabs={TABS} />
      <Toolbar search={<SearchInput value={q} onChange={setQ} placeholder="Search campaigns" />} />
    </>
  );
}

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
      <CampaignsHead />
      {/* Keyed by the query, so a new search starts from the first page again. */}
      <CampaignList key={`${search.q}|${search.status}`} initial={{ rows: data.rows, nextCursor: data.nextCursor }} query={search} action={add} />
    </>
  );
}
