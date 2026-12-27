import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Panel } from "@foundry/ui/admin/panel";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { CampaignEditor } from "../../../../components/campaigns/campaign-editor";
import { NotSetUp } from "../../../../components/campaigns/not-set-up";
import { PageHeader } from "../../../../components/shell/page-header";
import { campaignEditorFn } from "../../../../lib/campaigns/campaigns.fns";
import { errorText } from "../../../../lib/error-copy";

type Search = { edit?: string };

// One screen for both: `?edit=<id>` opens a draft, none starts a new campaign.
export const Route = createFileRoute("/app/staff/campaigns/new")({
  validateSearch: (s: Record<string, unknown>): Search => ({ edit: typeof s.edit === "string" && s.edit ? s.edit.slice(0, 100) : undefined }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => campaignEditorFn({ data: { id: deps.edit } }),
  pendingComponent: () => {
    const title = Route.useSearch().edit ? "Edit campaign" : "New campaign";
    return (
      <>
        <PageHeader title={title} crumbs={[{ label: "Campaigns", to: "/app/staff/campaigns" }, { label: title }]} />
        <PageLoading layout="form" className="px-4 pb-4" />
      </>
    );
  },
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: NewCampaignPage,
});

function NewCampaignPage() {
  const data = Route.useLoaderData();
  if (!data) return <DeniedState />;
  const title = data.setUp && data.campaign ? "Edit campaign" : "New campaign";
  const crumbs = [{ label: "Campaigns", to: "/app/staff/campaigns" }, { label: title }];
  if (!data.setUp)
    return (
      <>
        <PageHeader title={title} crumbs={crumbs} />
        <NotSetUp />
      </>
    );
  return (
    <>
      <PageHeader title={title} crumbs={crumbs} />
      <div className="px-4 pb-8">
        <Panel>
          <div className="p-4">
            {data.missing ? <p className="text-sm text-muted-foreground">That campaign no longer exists. Go back to the list.</p> : <CampaignEditor key={data.campaign?.id ?? "new"} lists={data.lists} {...(data.campaign ? { campaign: data.campaign } : {})} />}
          </div>
        </Panel>
      </div>
    </>
  );
}
