import { Panel } from "@foundry/ui/admin/panel";
import { Bar, FieldSkeleton, Loading, RowListSkeleton, SettingsCardSkeleton, type SkeletonColumn, TableSkeleton, ToolbarSkeleton } from "@foundry/ui/admin/org/skeletons";
import { Skeleton } from "@foundry/ui/skeleton";
import { PropertiesCard, PropertyRow } from "../inquiries/property-row";
import { STAGES } from "../../lib/inquiries/stages";
import { PageHeader } from "../shell/page-header";

const inquiryColumns: SkeletonColumn[] = [
  { header: "Contact", w: "w-40", lines: 2 },
  { header: "Phone", w: "w-32", secondary: true },
  { header: "Stage", pill: true },
  { header: "Owner", w: "w-28", secondary: true },
  { header: "Next follow-up", w: "w-24" },
  { header: "Source", w: "w-20", secondary: true },
];

export function InquiriesSkeleton() {
  return (
    <>
      <PageHeader crumbs={[{ label: "Inquiries" }]} />
      <nav aria-hidden="true" className="flex gap-1 px-3 pb-2">
        {["w-12", "w-20", "w-8"].map((w) => (
          <div key={w} className="flex h-9 items-center px-3">
            <Skeleton className={`h-4 ${w}`} />
          </div>
        ))}
      </nav>
      <ToolbarSkeleton />
      <TableSkeleton columns={inquiryColumns} />
      <Loading />
    </>
  );
}

export function SourcesSkeleton() {
  return (
    <>
      <PageHeader crumbs={[{ label: "Sources" }]} description="The channels inquiries come from." />
      <div className="flex flex-wrap items-center gap-2 px-4 pb-4">
        <Skeleton className="h-9 w-28" />
        <Skeleton shape="pill" className="h-7 w-24" />
        <Skeleton shape="pill" className="h-7 w-24" />
      </div>
      <Panel>
        <div className="divide-y" aria-hidden="true">
          {[2, 3, 1].map((subs, i) => (
            <section key={i} className="grid gap-3 p-4">
              <div className="flex items-center gap-3">
                <Skeleton className="h-6 w-32" />
                <Skeleton className="h-4 w-16" />
                <span className="ml-auto flex items-center gap-2">
                  <Skeleton className="size-9" />
                  <Skeleton shape="pill" className="h-5 w-9" />
                </span>
              </div>
              <ul className="grid gap-2">
                {Array.from({ length: subs }, (_, j) => (
                  <li key={j} className="flex items-center gap-3 text-sm">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-4 w-14" />
                    <span className="ml-auto flex items-center gap-2">
                      <Skeleton className="size-9" />
                      <Skeleton shape="pill" className="h-5 w-9" />
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </Panel>
      <Loading />
    </>
  );
}

const crumbs = [{ label: "Inquiries", to: "/inquiries" }, { label: "Inquiry" }];

export function InquiryDetailSkeleton() {
  return (
    <>
      <PageHeader crumbs={crumbs} actions={<Skeleton className="size-8" />} />
      <div className="flex flex-wrap gap-2 px-4 pb-6" aria-hidden="true">
        {Array.from({ length: 7 }, (_, n) => (
          <Skeleton key={n} shape="pill" className="h-8 w-24" />
        ))}
      </div>
      <div className="grid items-start gap-6 px-4 pb-8 lg:grid-cols-[minmax(0,1fr)_20rem]" aria-hidden="true">
        <aside className="order-first lg:order-last">
          <PropertiesCard>
            {["Owner", "Next follow-up", "Source", "Company", "Phone", "Email", "Created"].map((l) => (
              <PropertyRow key={l} label={l}>
                <Bar w="w-28" />
              </PropertyRow>
            ))}
          </PropertiesCard>
        </aside>
        <div className="grid min-w-0 gap-8">
          <section className="grid gap-3">
            <h2 className="text-sm font-semibold">Requirements</h2>
            <Bar w="w-full" lines={2} />
          </section>
          <section className="grid gap-3">
            <h2 className="text-sm font-semibold">Activity</h2>
            <div className="grid gap-3 rounded-lg border bg-card p-3">
              <Skeleton className="h-[4.75rem] w-full" />
              <div className="flex items-center justify-between">
                <Skeleton className="h-8 w-40" />
                <Skeleton className="h-8 w-28" />
              </div>
            </div>
            <ul className="grid gap-3">
              {[0, 1, 2].map((i) => (
                <li key={i} className="flex gap-3">
                  <Skeleton shape="pill" className="size-6 shrink-0" />
                  <div className="grid flex-1 gap-1 rounded-lg border bg-card p-3">
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="h-5 w-3/4" />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
      <Loading />
    </>
  );
}

export function BoardSkeleton() {
  return (
    <div className="flex gap-3 overflow-hidden px-4 pb-4" aria-hidden="true">
      {STAGES.map((stage, col) => (
        <div key={stage} className="grid w-72 shrink-0 content-start gap-2 rounded-xl border bg-card p-2">
          <div className="flex h-8 items-center justify-between px-1">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-4 w-5" />
          </div>
          {Array.from({ length: Math.max(1, 3 - (col % 3)) }, (_, i) => (
            <Skeleton key={i} className="h-[4.5rem] w-full" />
          ))}
        </div>
      ))}
    </div>
  );
}

export function AdminSkeleton() {
  return (
    <>
      <PageHeader crumbs={[{ label: "Organisations" }]} description="Platform administration. Only super admins see this page." />
      <div className="grid max-w-4xl gap-6 px-4 pb-8">
        <SettingsCardSkeleton title="Create organisation" description="Each organisation has its own people, roles, inquiries and sources.">
          <div className="grid gap-3 sm:grid-cols-2" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <FieldSkeleton key={i} />
            ))}
          </div>
        </SettingsCardSkeleton>
        <SettingsCardSkeleton title="All organisations" action={false}>
          <RowListSkeleton />
        </SettingsCardSkeleton>
      </div>
      <Loading />
    </>
  );
}

export function OrgChartSkeleton() {
  return (
    <div className="px-4 pb-8">
      <SettingsCardSkeleton title="Org chart" description="Who reports to whom, with each person's teams. Set reporting lines from Members." action={false}>
        <div className="flex flex-wrap justify-center gap-4" aria-hidden="true">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-20 w-56 rounded-xl" />
          ))}
        </div>
      </SettingsCardSkeleton>
      <Loading />
    </div>
  );
}

export function DocsSkeleton() {
  return (
    <>
      <PageHeader title="Docs" crumbs={[{ label: "Docs" }]} actions={<Skeleton className="h-9 w-28" />} />
      <div className="grid gap-3 px-4 pb-8">
        <Skeleton className="h-9 w-56" />
        <RowListSkeleton rows={5} />
      </div>
    </>
  );
}

export function DocPageSkeleton() {
  return (
    <>
      <PageHeader crumbs={[{ label: "Docs", to: "/docs" }, { label: "Doc" }]} />
      <div className="grid gap-3 px-4 pb-8" aria-hidden="true">
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="h-96 w-full" />
      </div>
    </>
  );
}
