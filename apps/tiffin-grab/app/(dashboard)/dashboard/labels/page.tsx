import { parseIsoDate } from "@/lib/dates/iso-date";
import { Suspense } from "react";
import { BoxIcon, CalendarDaysIcon, LayoutListIcon, PackageIcon, TagIcon, TruckIcon } from "lucide-react";
import { StatCards, StatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { zonedDateIso } from "@foundry/commons";
import { Skeleton } from "@foundry/ui/skeleton";
import { requirePagePermission } from "@/lib/auth/guards";
import { getAppSettings } from "@/lib/settings";
import { dailyLabelSheet } from "@/lib/menu/daily-labels.service";
import { listDayDeliveryStatuses } from "@/lib/deliveries/day-deliveries";
import { getKitchenPackingSheet } from "@/lib/menu/kitchen-packing-sheet.service";
import { HolidayBanner } from "@/components/dashboard/holiday-banner";
import { getSession } from "@/lib/auth/session";
import { holidaysOn } from "@/lib/deliveries/holidays.service";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs";
import { PageShell, PageHeader, SectionCard } from "@/components/ds";
import { LabelDatePicker } from "./label-date-picker";
import { LabelsExportButton } from "./labels-export-button";
import { LabelsPrintButton } from "./labels-print-button";
import { DeliveryStatusList } from "./delivery-status-list";
import { LabelsTable } from "./labels-table";
import { groupKitchenCounts } from "@/lib/menu/kitchen-groups";
import { KitchenCounts, LabelList } from "./labels-view";
import { isGoingOut } from "@/lib/deliveries/label-status";
import { foodCategoryRef } from "@/lib/catalog/food-category-ref";
import { CategorySwitch } from "../menus/category-switch";
import { LabelsTabs } from "./labels-tabs";
import { requestNow } from "@/lib/dates/request-now";
import { unreleasedWeekMessage } from "@/lib/menu/unreleased-week";

type SearchParams = Promise<{ date?: string; tab?: string; category?: string }>;

export default async function LabelsPage({ searchParams }: { searchParams: SearchParams }) {
  const { date: dateParam } = await searchParams;
  // Remount the Suspense tree when the day changes. Without this, soft-nav via the
  // date picker can leave packing-sheet <tr>s from the previous day in the client
  // Table while the Orders stat already reflects the new sheet.
  const dateKey = parseIsoDate(dateParam) ?? "today";

  return (
    <PageShell>
      <PageHeader
        icon={TagIcon}
        title="Daily labels"
        subtitle="Kitchen packing sheet and container labels for one delivery day."
      />
      <Suspense key={dateKey} fallback={<LabelsData.Skeleton />}>
        <LabelsData searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}

async function LabelsData({ searchParams }: { searchParams: SearchParams }) {
  await requirePagePermission({ delivery: ["read"] });
  const { date: dateParam, tab, category: categoryParam } = await searchParams;
  const { timezone } = await getAppSettings();
  const activeCategories = (await foodCategoryRef()).filter((c) => c.active);
  const category = activeCategories.find((c) => c.key === categoryParam)?.key ?? "tiffin";

  // Default to today in the app timezone, the same clock the rest of the app runs on.
  const today = zonedDateIso(requestNow(), timezone);
  const date = parseIsoDate(dateParam) ?? today;

  const [sheet, packing, deliveries, closed] = await Promise.all([
    dailyLabelSheet(date, category),
    getKitchenPackingSheet(date, category),
    listDayDeliveryStatuses(date, category),
    getSession().then(resolveSessionVisibleOrgIds).then((visible) => holidaysOn(date, visible)),
  ]);
  const catQuery = category === "tiffin" ? "" : `&category=${encodeURIComponent(category)}`;
  const containers = groupKitchenCounts(sheet.counts).reduce((n, g) => n + g.containers, 0);
  const noMenu = sheet.menuWeekPublicId == null ? (
    <SectionCard title="No menu released">
      <p className="text-muted-foreground text-sm">{unreleasedWeekMessage(sheet.weekStart)}</p>
    </SectionCard>
  ) : null;

  return (
    <>
      {activeCategories.length > 1 ? <CategorySwitch categories={activeCategories} value={category} basePath="/dashboard/labels" keep={{ date, tab }} /> : null}
      <HolidayBanner closed={closed} />
      <SectionCard title="Day">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <LabelDatePicker date={date} today={today} />
          <div className="flex gap-2">
            <LabelsExportButton sheet={packing} dateIso={date} category={category} />
            <LabelsPrintButton
              dateIso={date}
              category={category}
              weekStart={sheet.weekStart}
              menuReleased={sheet.menuWeekPublicId != null}
              labelCount={sheet.labels.length}
            />
          </div>
        </div>
      </SectionCard>

      <StatCards
        items={[
          { icon: PackageIcon, label: "Orders", value: packing.rows.length, hint: "one row per tiffin (eating day)", href: `/dashboard/labels?date=${date}&tab=packing${catQuery}` },
          // Same number Dispatch shows as stops: held, paused and cancelled rows are listed but not going out.
          { icon: TruckIcon, label: "Stops", value: deliveries.filter(isGoingOut).length, hint: `going out · ${deliveries.length} listed`, href: `/dashboard/labels?date=${date}&tab=deliveries&out=1${catQuery}` },
          { icon: LayoutListIcon, label: "Item slots", value: packing.itemHeaders.length, hint: "columns on the packing sheet" },
          { icon: BoxIcon, label: "Containers", value: containers, hint: "to pack for this day" },
          sheet.menuWeekPublicId
            ? { icon: CalendarDaysIcon, label: "Menu week", value: sheet.weekStart, hint: "released" }
            : { icon: CalendarDaysIcon, label: "Menu week", value: "Not released", tone: "bad", hint: "kitchen counts and labels wait on it" },
        ]}
      />

      <LabelsTabs
        date={date}
        counts={{
          packing: packing.rows.length,
          // Same number Dispatch shows as stops: held, paused and cancelled rows are listed but not going out.
          deliveries: deliveries.filter(isGoingOut).length,
          kitchen: sheet.counts.length,
          labels: sheet.labels.length,
        }}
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
              <KitchenCounts counts={sheet.counts} byRoute={sheet.byRoute} />
            </SectionCard>
          ),
          // A meal week that is not released still names who gets no label.
          labels: (sheet.missingMenu.length ? null : noMenu) ?? (
            <SectionCard title="Labels">
              <LabelList labels={sheet.labels} missingMenu={sheet.missingMenu} />
            </SectionCard>
          ),
        }}
      />
    </>
  );
}

LabelsData.Skeleton = function LabelsDataSkeleton() {
  return (
    <>
      <SectionCard title="Day">
        <Skeleton className="h-9 w-64" />
      </SectionCard>
      <StatCardsSkeleton count={5} />
      <Skeleton className="h-9 w-full max-w-xl" />
      <SectionCard title="Packing sheet">
        <Skeleton className="h-96 w-full" />
      </SectionCard>
    </>
  );
};
