import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { TruckIcon } from "lucide-react";
import { DELIVERY_COLUMN_IDS, type NumberedStop, STOP_COLUMN_IDS, STOP_COLUMNS, type StopColumn, stopRows } from "../../../../components/dispatch/stop-columns";
import { DateNav } from "../../../../components/kitchen/date-nav";
import { downloadCsv, downloadXlsx, ExportMenu } from "../../../../components/kitchen/label-print";
import { ColumnPicker, useColumns } from "../../../../components/page/column-picker";
import { EmptyState } from "../../../../components/page/empty-state";
import { ListToolbar } from "../../../../components/page/list-toolbar";
import { filterRows, listSearch } from "../../../../components/page/paging";
import { StatCards } from "../../../../components/page/stat";
import { PageHeader } from "../../../../components/shell/page-header";
import { routesDayFn } from "../../../../lib/dispatch/dispatch.fns";
import type { RoutesDay } from "../../../../lib/dispatch/service";
import { errorText } from "../../../../lib/error-copy";
import { kitchenSearch } from "../../../../lib/kitchen/schemas";
import { fromIso } from "../../../../lib/plan-builder";

export const Route = createFileRoute("/app/staff/dispatch/")({
  validateSearch: (s: Record<string, unknown>) => ({ ...kitchenSearch.parse(s), ...listSearch(s, "area", "kind", "address") }),
  // Only the day is loaded; search and filters work on it in the browser.
  loaderDeps: ({ search }) => ({ date: search.date }),
  loader: ({ deps }) => routesDayFn({ data: deps }),
  pendingComponent: () => (
    <>
      <PageHeader crumbs={[{ label: "Dispatch" }, { label: "Routes" }]} />
      <div className="grid gap-2">
        <ListToolbar placeholder="Search stops" />
        <PageLoading layout="list" className="px-4 pb-4" />
      </div>
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: RoutesPage,
});

const fullDay = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function RoutesPage() {
  const day = Route.useLoaderData();
  return day ? (
    <Routes day={day} />
  ) : (
    <>
      <PageHeader crumbs={[{ label: "Dispatch" }, { label: "Routes" }]} />
      <DeniedState />
    </>
  );
}

function Routes({ day }: { day: RoutesDay }) {
  const search = Route.useSearch();
  const cols = useColumns("gharka.routes.columns.v1", STOP_COLUMN_IDS, DELIVERY_COLUMN_IDS);
  const offered = STOP_COLUMNS.filter((c) => day.customers || !c.customer);
  const visible = offered.filter((c) => cols.shown.includes(c.id));
  const groups = (["Delivery", "Kitchen"] as const).map((g) => ({ label: g, columns: offered.filter((c) => c.group === g).map((c) => ({ id: c.id, name: c.header })) }));
  // Stops keep their number on the full route, so a filtered sheet still matches the printed one.
  const shown = day.routes
    .map((r) => ({
      ...r,
      stops: filterRows(
        r.stops.map((s, i) => ({ ...s, n: i + 1 })),
        search,
        (s) => [s.customerName, s.orderId, s.phone, s.address, s.planName],
        {
          area: () => r.key === search.area,
          kind: (s, v) => Boolean(s.makeup) === (v === "makeup"),
          // A stop with a hidden name hides its address too, which is not a missing one.
          address: (s, v) => (v === "yes" ? Boolean(s.address) : !s.address && Boolean(s.customerName)),
        },
      ),
    }))
    .filter((r) => r.stops.length);
  // Search and filters drive the export too: the sheet holds the stops on screen.
  const stops = shown.flatMap((r) => r.stops);
  const xlsx = (file: string, columns: StopColumn[]) => void downloadXlsx(`${file}-${day.date}.xlsx`, [{ name: "Deliveries", rows: stopRows(stops, columns) }]);
  const exports = [
    { label: "Shown columns to XLS", run: () => xlsx("deliveries", visible) },
    { label: "Shown columns to CSV", run: () => downloadCsv(`deliveries-${day.date}.csv`, stopRows(stops, visible)) },
    { label: "All columns to XLS", run: () => xlsx("deliveries-all", offered) },
  ];
  return (
    <>
      <PageHeader crumbs={[{ label: "Dispatch" }, { label: "Routes" }]} actions={<ExportMenu options={exports} disabled={!stops.length} />} />
      <div className="grid grid-cols-1 gap-4 pb-8">
        <div className="grid gap-2 px-4">
          <DateNav to="/app/staff/dispatch" date={day.date} step={1} noun="day" currentLabel="Today" />
          <h2 className="text-base font-semibold">{fullDay.format(fromIso(day.date))}</h2>
        </div>
        <div className="px-4">
          <StatCards
            items={[
              { label: "Stops", value: day.stops, hint: "deliveries going out" },
              { label: "Routes", value: day.routes.length, hint: "one per area" },
              { label: "Paused", value: day.paused, hint: "not going today" },
              { label: "No address", value: day.noAddress, hint: day.noAddress ? "fix before the driver leaves" : "every stop has one" },
            ]}
          />
        </div>
        <div className="px-4 print:hidden">
          <ListToolbar
            placeholder="Search stops"
            facets={[
              { key: "area", label: "Area", options: day.routes.map((r) => ({ value: r.key, label: r.area })) },
              { key: "kind", label: "Day", options: [{ value: "regular", label: "Regular" }, { value: "makeup", label: "Make-up" }] },
              { key: "address", label: "Address", options: [{ value: "yes", label: "Has address" }, { value: "no", label: "No address" }] },
            ]}
          >
            <ColumnPicker groups={groups} shown={cols.shown} onChange={cols.save} />
          </ListToolbar>
        </div>
        {shown.length ? (
          shown.map((r) => (
            <section key={r.key} aria-label={r.area} className="grid grid-cols-1 gap-2 break-inside-avoid">
              <h3 className="px-4 text-sm font-medium">
                {r.area}
                {r.emirate ? `, ${r.emirate}` : ""} <span className="text-muted-foreground">· {r.stops.length} {r.stops.length === 1 ? "stop" : "stops"}</span>
              </h3>
              <Panel>
                <ResourceTable
                  label={`Stops in ${r.area}`}
                  rows={r.stops}
                  rowKey={(s) => s.deliveryId}
                  empty="No stops."
                  columns={[{ header: "Stop", numeric: true, cell: (s) => s.n }, ...visible.map((c) => ({ header: c.header, cell: (s: NumberedStop) => (c.cell ?? c.text)(s) }))]}
                />
              </Panel>
            </section>
          ))
        ) : (
          <Panel>
            <EmptyState icon={TruckIcon} title={day.routes.length ? "No stop matches that search" : "No deliveries on this day"} />
          </Panel>
        )}
      </div>
    </>
  );
}
