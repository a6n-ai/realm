import type { Bound } from "@/lib/runtime/bound";
import type { ReactNode } from "react";
import Link from "@/lib/web/link";
import { ClipboardListIcon, InboxIcon, ListPlusIcon, PlusIcon, TrendingUpIcon, UsersIcon, XCircleIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@foundry/ui/tabs";
import { StatCards } from "@/components/dashboard/stat-cards";
import type { QueueTab } from "@/lib/inquiries/inquiries.service.d1";
import type { inquiryStats, leadQueueData, newInquiryData, nextLeadsData, nextRenewalsData } from "@/lib/inquiries/inquiries-list.page-data.d1";
import { inquirySpec } from "@/lib/inquiries/inquiry-facets";
import { reassignInquiry } from "./actions";
import { InquiriesExportButton } from "./inquiries-export-button";
import { InquiriesList } from "./inquiries-list";
import { AddInquirySheet } from "./new-inquiry-form";
import { NextLeadsGrid } from "./next-leads-grid";
import { NextRenewalsGrid } from "./next-renewals-grid";
import { QueueTabs } from "./queue-tabs";
import { QuickAddDialog } from "./quick-add/quick-add-dialog";

type Loaded<F extends (...args: never[]) => unknown> = NonNullable<Awaited<ReturnType<F>>>;

const EMPTY_COPY: Record<QueueTab, string> = {
  due: "Nobody to chase today.",
  overdue: "Nothing overdue.",
  upcoming: "No follow-ups scheduled.",
  open: "No open inquiries.",
  closed: "No closed inquiries.",
  quick: "No quick adds waiting. Paste numbers to add some.",
};

const STAT_ICONS = { total: ClipboardListIcon, lead: InboxIcon, follow_up: UsersIcon, took: TrendingUpIcon, lost: XCircleIcon };

export function InquiryStatsView({ items }: { items: Loaded<Bound<typeof inquiryStats>> }) {
  return <StatCards items={items.map(({ key, ...item }) => ({ ...item, icon: STAT_ICONS[key] }))} />;
}

function newInquirySheet(sheet: Loaded<Bound<typeof newInquiryData>>["sheet"]) {
  return (
    <AddInquirySheet
      {...sheet}
      trigger={
        <Button>
          <PlusIcon className="size-4" />
          New inquiry
        </Button>
      }
    />
  );
}

export function NewInquiryActions({ data: { sheet, canExport } }: { data: Loaded<Bound<typeof newInquiryData>> }) {
  return (
    <>
      {canExport && <InquiriesExportButton />}
      <QuickAddDialog
        sources={sheet.sources}
        trigger={
          <Button variant="outline">
            <ListPlusIcon className="size-4" />
            Quick add
          </Button>
        }
      />
      {newInquirySheet(sheet)}
    </>
  );
}

export function NextLeadsView({ data }: { data: Loaded<Bound<typeof nextLeadsData>> }) {
  return <NextLeadsGrid {...data} />;
}

export function NextRenewalsView({ data }: { data: Loaded<Bound<typeof nextRenewalsData>> }) {
  return <NextRenewalsGrid {...data} />;
}

/** Leads (the default) or Renewals, the plans that need a follow-up. The switch shows only to viewers who can read orders. */
export function InquiryQueueFrame({ view, canRenewals, owner, children }: { view: "leads" | "renewals"; canRenewals: boolean; owner: string | undefined; children: ReactNode }) {
  const keep = owner ? `owner=${encodeURIComponent(owner)}` : "";
  const leadsHref = keep ? `/dashboard/inquiries?${keep}` : "/dashboard/inquiries";
  const renewalsHref = `/dashboard/inquiries?${["view=renewals", keep].filter(Boolean).join("&")}`;
  return (
    <div className="flex flex-col gap-4">
      {canRenewals && (
        <Tabs value={view}>
          <TabsList variant="line" aria-label="Follow-up views">
            <TabsTrigger value="leads" render={<Link href={leadsHref} prefetch={false} />}>
              Leads
            </TabsTrigger>
            <TabsTrigger value="renewals" render={<Link href={renewalsHref} prefetch={false} />}>
              Renewals
            </TabsTrigger>
          </TabsList>
        </Tabs>
      )}
      {children}
    </div>
  );
}

export function LeadQueueView({ data: { queue, counts, options, sheet, ...list } }: { data: Loaded<Bound<typeof leadQueueData>> }) {
  // A zone filter with no zones to pick is left out.
  const spec = inquirySpec(options).filter((f) => !("field" in f && f.field === "zone" && !options.zones.length));
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <QueueTabs counts={counts} />
      </div>
      <InquiriesList {...list} emptyMessage={EMPTY_COPY[queue]} spec={spec} reassignAction={reassignInquiry} emptyCta={newInquirySheet(sheet)} />
    </div>
  );
}
