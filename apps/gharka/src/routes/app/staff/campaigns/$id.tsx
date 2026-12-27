import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Panel } from "@foundry/ui/admin/panel";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { CampaignDetail } from "../../../../components/campaigns/campaign-detail";
import { NotSetUp } from "../../../../components/campaigns/not-set-up";
import { PageHeader } from "../../../../components/shell/page-header";
import { campaignFn } from "../../../../lib/campaigns/campaigns.fns";
import { errorText } from "../../../../lib/error-copy";

export const Route = createFileRoute("/app/staff/campaigns/$id")({
  loader: ({ params }) => campaignFn({ data: { id: params.id } }),
  pendingComponent: () => (
    <>
      <PageHeader title="Campaign" crumbs={[{ label: "Campaigns", to: "/app/staff/campaigns" }, { label: "Campaign" }]} />
      <PageLoading layout="detail" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: CampaignPage,
});

function CampaignPage() {
  const data = Route.useLoaderData();
  if (!data) return <DeniedState />;
  const ready = data.setUp && data.page.state === "ready" ? data.page : null;
  const title = ready?.campaign.name ?? "Campaign";
  const crumbs = [{ label: "Campaigns", to: "/app/staff/campaigns" }, { label: title }];
  return (
    <>
      <PageHeader title={title} crumbs={crumbs} />
      {!data.setUp ? (
        <NotSetUp />
      ) : (
        <div className="px-4 pb-8">
          <Panel>
            <div className="p-4">
              {ready ? (
                <CampaignDetail key={ready.campaign.id} campaign={ready.campaign} stats={ready.stats} lists={ready.lists} canWrite={data.canWrite} canSend={data.canSend} />
              ) : (
                <p className="text-sm text-muted-foreground">That campaign no longer exists. Go back to the list.</p>
              )}
            </div>
          </Panel>
        </div>
      )}
    </>
  );
}
