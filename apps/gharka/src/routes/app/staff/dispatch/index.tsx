import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { Button } from "@foundry/ui/admin/button";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { PrinterIcon, TruckIcon } from "lucide-react";
import { DateNav } from "../../../../components/kitchen/date-nav";
import { LINK } from "../../../../components/link-class";
import { EmptyState } from "../../../../components/page/empty-state";
import { ListToolbar } from "../../../../components/page/list-toolbar";
import { filterRows, listSearch } from "../../../../components/page/paging";
import { StatCards } from "../../../../components/page/stat";
import { PageHeader } from "../../../../components/shell/page-header";
import { routesDayFn } from "../../../../lib/dispatch/dispatch.fns";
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

function Two({ top, sub }: { top: string; sub?: string | null }) {
  return (
    <span className="grid whitespace-normal">
      <span className="font-medium">{top}</span>
      {sub ? <span className="text-xs text-muted-foreground whitespace-pre-line">{sub}</span> : null}
    </span>
  );
}

function RoutesPage() {
  const day = Route.useLoaderData();
  return (
    <>
      <PageHeader
        crumbs={[{ label: "Dispatch" }, { label: "Routes" }]}
        actions={
          day?.stops ? (
            <Button variant="outline" className="print:hidden" onClick={() => window.print()} prefix={<PrinterIcon />}>
              Print
            </Button>
          ) : undefined
        }
      />
      {day ? <Routes /> : <DeniedState />}
    </>
  );
}

function Routes() {
  const day = Route.useLoaderData()!;
  const search = Route.useSearch();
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
  return (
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
        />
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
                columns={[
                  { header: "#", numeric: true, cell: (s) => s.n },
                  {
                    header: "Customer",
                    cell: (s) => (
                      <span className="grid">
                        <span className="font-medium">{s.customerName ?? "Name hidden"}</span>
                        <ConsoleLink to={`/app/staff/orders/${s.orderId}`} className={`${LINK} font-mono text-xs print:hidden`}>
                          {s.orderId}
                        </ConsoleLink>
                        {s.phone ? <span className="text-xs text-muted-foreground">{s.phone}</span> : null}
                      </span>
                    ),
                  },
                  { header: "Address", cell: (s) => <Two top={s.address ?? (s.customerName ? "No address" : "Hidden")} sub={s.instructions} /> },
                  { header: "Plan", cell: (s) => <Two top={s.planName} sub={[s.meals, s.makeup ? "Make-up day" : null, s.notes].filter(Boolean).join(" · ")} /> },
                ]}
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
  );
}
