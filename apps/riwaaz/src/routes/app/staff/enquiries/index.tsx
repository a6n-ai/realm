import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Pager } from "@foundry/ui/admin/pager";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { SearchTabs } from "@foundry/ui/admin/search-tabs";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { InboxIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { EnquiryDialog, STAGE_LABEL } from "../../../../components/enquiries/forms";
import { ListToolbar } from "../../../../components/page/list-toolbar";
import { listSearch } from "../../../../components/page/paging";
import { PageHeader } from "../../../../components/shell/page-header";
import { enquiriesFn } from "../../../../lib/enquiries/enquiries.fns";
import { ENQUIRY_TABS, type EnquiryTab } from "../../../../lib/enquiries/schemas";
import { ENQUIRY_PAGE } from "../../../../lib/enquiries/service";
import { errorText } from "../../../../lib/error-copy";
import { type LeadSource, sourceName } from "../../../../lib/lead-sources/schemas";

type Search = { tab?: EnquiryTab; q?: string; source?: string; page?: number };
const TAB_LABEL: Record<EnquiryTab, string> = { open: "Open", due: "Follow up due", won: "Won", lost: "Lost", all: "All" };
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

export const Route = createFileRoute("/app/staff/enquiries/")({
  validateSearch: (s: Record<string, unknown>): Search => ({ ...listSearch(s, "source"), tab: ENQUIRY_TABS.find((t) => t === s.tab) }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => enquiriesFn({ data: { tab: deps.tab ?? "open", q: deps.q, source: deps.source, page: deps.page ?? 1 } }),
  pendingComponent: () => (
    <>
      <PageHeader title="Enquiries" crumbs={[{ label: "Enquiries" }]} />
      <EnquiriesHead />
      <ListSkeleton />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: EnquiriesPage,
});

// Also what shows while the list loads, so tabs, search and filter never leave the page.
function EnquiriesHead({ counts, sources }: { counts?: Record<EnquiryTab, number>; sources?: readonly LeadSource[] }) {
  return (
    <>
      <SearchTabs param="tab" reset={["page"]} tabs={ENQUIRY_TABS.map((t) => ({ value: t, label: TAB_LABEL[t], count: counts?.[t] }))} />
      <ListToolbar placeholder="Search name, phone or email" facets={sources && [{ key: "source", label: "Source", options: sources.map((s) => ({ value: s.key, label: s.name })) }]} />
    </>
  );
}

function EnquiriesPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const goTo = useNavigate();
  const [creating, setCreating] = useState(false);
  if (!data) return <DeniedState />;
  const add = data.canCreate ? (
    <Button onClick={() => setCreating(true)} prefix={<PlusIcon />}>
      New enquiry
    </Button>
  ) : null;

  return (
    <>
      <PageHeader title="Enquiries" crumbs={[{ label: "Enquiries" }]} actions={add} />
      <EnquiriesHead counts={data.counts} sources={data.sources} />
      <Panel>
        <ResourceTable
          label="Enquiries"
          rows={data.rows}
          offset={(data.page - 1) * ENQUIRY_PAGE}
          rowKey={(e) => e.id}
          rowLabel={(e) => e.name}
          rowHref={(e) => ({ to: `/app/staff/enquiries/${e.id}` })}
          empty={
            search.q || search.source ? (
              "No enquiry matches that search."
            ) : (
              <EmptyState icon={InboxIcon} title={`No ${TAB_LABEL[search.tab ?? "open"].toLowerCase()} enquiries`} description="Website enquiries land here. Log a call or a message too." action={add} />
            )
          }
          columns={[
            { header: "Name", kind: "name", cell: (e) => e.name },
            { header: "Contact", kind: "mono", secondary: true, cell: (e) => e.contact },
            { header: "Occasion", secondary: true, cell: (e) => <span className="line-clamp-1 max-w-72">{e.occasion}</span> },
            { header: "Source", secondary: true, cell: (e) => sourceName(data.sources, e.source) },
            { header: "Owner", secondary: true, cell: (e) => e.ownerName ?? "—" },
            {
              header: "Follow up",
              cell: (e) =>
                e.nextFollowUpAt ? <span className={e.nextFollowUpAt <= data.now ? "font-medium text-destructive" : undefined}>{day.format(e.nextFollowUpAt)}</span> : "—",
            },
            { header: "Stage", cell: (e) => <Badge variant={e.stage === "won" ? "secondary" : e.stage === "lost" ? "outline" : "default"}>{STAGE_LABEL[e.stage]}</Badge> },
            { header: "Added", kind: "time", secondary: true, cell: (e) => day.format(e.createdAt) },
          ]}
        />
      </Panel>
      <div className="px-4 pb-8">
        <Pager page={data.page} pages={data.pages} />
      </div>
      {creating ? <EnquiryDialog sources={data.sources} onClose={() => setCreating(false)} onSaved={(id) => void goTo({ to: "/app/staff/enquiries/$id", params: { id } })} /> : null}
    </>
  );
}
