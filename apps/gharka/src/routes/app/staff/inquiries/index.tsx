import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Pager } from "@foundry/ui/admin/pager";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { SearchTabs } from "@foundry/ui/admin/search-tabs";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { InboxIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { InquiryDialog, STAGE_LABEL } from "../../../../components/inquiries/forms";
import { Panel } from "@foundry/ui/admin/panel";
import { PageHeader } from "../../../../components/shell/page-header";
import { errorText } from "../../../../lib/error-copy";
import { inquiriesFn } from "../../../../lib/inquiries/inquiries.fns";
import { INQUIRY_PAGE } from "../../../../lib/inquiries/service";
import { INQUIRY_TABS, type InquiryTab } from "../../../../lib/inquiries/schemas";
import { type LeadSource, sourceName } from "../../../../lib/lead-sources/schemas";
import { ListToolbar } from "../../../../components/page/list-toolbar";
import { listSearch } from "../../../../components/page/paging";

type Search = { tab?: InquiryTab; q?: string; source?: string; page?: number };
const TAB_LABEL: Record<InquiryTab, string> = { open: "Open", due: "Follow up due", converted: "Converted", lost: "Lost", all: "All" };
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Dubai" });

export const Route = createFileRoute("/app/staff/inquiries/")({
  validateSearch: (s: Record<string, unknown>): Search => ({ ...listSearch(s, "source"), tab: INQUIRY_TABS.find((t) => t === s.tab) }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => inquiriesFn({ data: { tab: deps.tab ?? "open", q: deps.q, source: deps.source, page: deps.page ?? 1 } }),
  pendingComponent: () => (
    <>
      <PageHeader title="Inquiries" crumbs={[{ label: "Inquiries" }]} />
      <InquiriesHead />
      <PageLoading layout="list" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: InquiriesPage,
});

// Also what shows while the list loads, so tabs, search and filter never leave the page.
function InquiriesHead({ counts, sources }: { counts?: Record<InquiryTab, number>; sources?: readonly LeadSource[] }) {
  return (
    <>
      <SearchTabs param="tab" reset={["page"]} tabs={INQUIRY_TABS.map((t) => ({ value: t, label: TAB_LABEL[t], count: counts?.[t] }))} />
      <ListToolbar placeholder="Search name, phone or email" facets={sources && [{ key: "source", label: "Source", options: sources.map((s) => ({ value: s.key, label: s.name })) }]} />
    </>
  );
}

function InquiriesPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const goTo = useNavigate();
  const [creating, setCreating] = useState(false);
  if (!data) return <DeniedState />;
  const add = data.canCreate ? (
    <Button onClick={() => setCreating(true)} prefix={<PlusIcon />}>
      New inquiry
    </Button>
  ) : null;

  return (
    <>
      <PageHeader title="Inquiries" crumbs={[{ label: "Inquiries" }]} actions={add} />
      <InquiriesHead counts={data.counts} sources={data.sources} />
      <Panel>
        <ResourceTable
          label="Inquiries"
          rows={data.rows}
          offset={(data.page - 1) * INQUIRY_PAGE}
          rowKey={(i) => i.id}
          rowLabel={(i) => i.name ?? i.phone ?? "Lead"}
          rowHref={(i) => ({ to: `/app/staff/inquiries/${i.id}` })}
          empty={
            search.q || search.source ? (
              "No lead matches that search."
            ) : (
              <EmptyState icon={InboxIcon} title={`No ${TAB_LABEL[search.tab ?? "open"].toLowerCase()} leads`} description="Log a call, a WhatsApp or a form enquiry here." />
            )
          }
          columns={[
            { header: "Lead", kind: "name", cell: (i) => i.name ?? i.phone },
            { header: "Phone", kind: "mono", secondary: true, cell: (i) => i.phone ?? "—" },
            { header: "Interested in", secondary: true, cell: (i) => i.planName ?? "—" },
            { header: "Source", secondary: true, cell: (i) => sourceName(data.sources, i.source) },
            {
              header: "Follow up",
              cell: (i) =>
                i.nextFollowUpAt ? (
                  <span className={i.nextFollowUpAt <= data.now ? "font-medium text-destructive" : undefined}>{day.format(i.nextFollowUpAt)}</span>
                ) : (
                  "—"
                ),
            },
            { header: "Stage", cell: (i) => <Badge variant={i.stage === "converted" ? "secondary" : i.stage === "lost" ? "outline" : "default"}>{STAGE_LABEL[i.stage]}</Badge> },
            { header: "Added", kind: "time", secondary: true, cell: (i) => day.format(i.createdAt) },
          ]}
        />
      </Panel>
      <div className="px-4 pb-8">
        <Pager page={data.page} pages={data.pages} />
      </div>
      {creating ? <InquiryDialog plans={data.plans} sources={data.sources} onClose={() => setCreating(false)} onSaved={(id) => void goTo({ to: "/app/staff/inquiries/$id", params: { id } })} /> : null}
    </>
  );
}
