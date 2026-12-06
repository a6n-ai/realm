import { Fragment } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { BoxIcon, CalendarDaysIcon, LayoutListIcon, PackageIcon, TagIcon, TruckIcon } from "lucide-react";
import { DeliveryStatusList } from "@/app/(dashboard)/dashboard/labels/delivery-status-list";
import { LabelDatePicker } from "@/app/(dashboard)/dashboard/labels/label-date-picker";
import { LabelsExportButton } from "@/app/(dashboard)/dashboard/labels/labels-export-button";
import { LabelsPrintButton } from "@/app/(dashboard)/dashboard/labels/labels-print-button";
import { LabelsTable } from "@/app/(dashboard)/dashboard/labels/labels-table";
import { LabelsTabs } from "@/app/(dashboard)/dashboard/labels/labels-tabs";
import { KitchenCounts, LabelList } from "@/app/(dashboard)/dashboard/labels/labels-view";
import Loading from "@/app/(dashboard)/dashboard/labels/loading";
import { CategorySwitch } from "@/app/(dashboard)/dashboard/menus/category-switch";
import { HolidayBanner } from "@/components/dashboard/holiday-banner";
import { StatCards } from "@/components/dashboard/stat-cards";
import { PageHeader, PageShell, SectionCard } from "@/components/ds";
import { isGoingOut } from "@/lib/deliveries/label-status";
import { groupKitchenCounts } from "@/lib/menu/kitchen-groups";
import { unreleasedWeekMessage } from "@/lib/menu/unreleased-week";
import { loadLabels } from "../../../lib/labels.fns";

export const Route = createFileRoute("/dashboard/labels/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  // ?tab= is left out: every tab's data is already loaded.
  loaderDeps: ({ search }) => ({ date: search.date, category: search.category }),
  loader: ({ deps }) => loadLabels({ data: deps }),
  pendingComponent: Loading,
  component: LabelsPage,
});

function LabelsPage() {
  const { date, today, category, categories, labels, counts, byRoute, weekStart, menuReleased, missingMenu, packing, deliveries, closed } = Route.useLoaderData();
  const { tab } = Route.useSearch();
  const catQuery = category === "tiffin" ? "" : `&category=${encodeURIComponent(category)}`;
  const containers = groupKitchenCounts(counts).reduce((n, g) => n + g.containers, 0);
  const goingOut = deliveries.filter(isGoingOut).length;
  const noMenu = menuReleased ? null : (
    <SectionCard title="No menu released">
      <p className="text-muted-foreground text-sm">{unreleasedWeekMessage(weekStart)}</p>
    </SectionCard>
  );

  return (
    <PageShell>
      <PageHeader icon={TagIcon} title="Daily labels" subtitle="Kitchen packing sheet and container labels for one delivery day." />
      {/* Remounts on another day, so no row of the previous day stays in a table. */}
      <Fragment key={date}>
        {categories.length > 1 ? <CategorySwitch categories={categories} value={category} basePath="/dashboard/labels" keep={{ date, tab }} /> : null}
        <HolidayBanner closed={closed} />
        <SectionCard title="Day">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <LabelDatePicker date={date} today={today} />
            <div className="flex gap-2">
              <LabelsExportButton sheet={packing} dateIso={date} category={category} />
              <LabelsPrintButton dateIso={date} category={category} weekStart={weekStart} menuReleased={menuReleased} labelCount={labels.length} />
            </div>
          </div>
        </SectionCard>

        <StatCards
          items={[
            { icon: PackageIcon, label: "Orders", value: packing.rows.length, hint: "one row per tiffin (eating day)", href: `/dashboard/labels?date=${date}&tab=packing${catQuery}` },
            // Same number Dispatch shows as stops: held, paused and cancelled rows are listed but not going out.
            { icon: TruckIcon, label: "Stops", value: goingOut, hint: `going out · ${deliveries.length} listed`, href: `/dashboard/labels?date=${date}&tab=deliveries&out=1${catQuery}` },
            { icon: LayoutListIcon, label: "Item slots", value: packing.itemHeaders.length, hint: "columns on the packing sheet" },
            { icon: BoxIcon, label: "Containers", value: containers, hint: "to pack for this day" },
            menuReleased
              ? { icon: CalendarDaysIcon, label: "Menu week", value: weekStart, hint: "released" }
              : { icon: CalendarDaysIcon, label: "Menu week", value: "Not released", tone: "bad", hint: "kitchen counts and labels wait on it" },
          ]}
        />

        <LabelsTabs
          date={date}
          counts={{ packing: packing.rows.length, deliveries: goingOut, kitchen: counts.length, labels: labels.length }}
          panels={{
            packing: (
              <SectionCard title="Packing sheet">
                <LabelsTable sheet={packing} />
              </SectionCard>
            ),
            deliveries: (
              <SectionCard title="Deliveries">
                <DeliveryStatusList rows={deliveries} />
              </SectionCard>
            ),
            kitchen: noMenu ?? (
              <SectionCard title="Kitchen counts">
                <KitchenCounts counts={counts} byRoute={byRoute} />
              </SectionCard>
            ),
            // A meal week that is not released still names who gets no label.
            labels: (missingMenu.length ? null : noMenu) ?? (
              <SectionCard title="Labels">
                <LabelList labels={labels} missingMenu={missingMenu} />
              </SectionCard>
            ),
          }}
        />
      </Fragment>
    </PageShell>
  );
}
