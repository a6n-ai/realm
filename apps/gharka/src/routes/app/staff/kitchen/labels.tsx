import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { Button } from "@foundry/ui/admin/button";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { PrinterIcon, TruckIcon } from "lucide-react";
import { DateNav } from "../../../../components/kitchen/date-nav";
import { LINK } from "../../../../components/link-class";
import { EmptyState } from "../../../../components/page/empty-state";
import { Panel } from "@foundry/ui/admin/panel";
import { PageHeader } from "../../../../components/shell/page-header";
import { errorText } from "../../../../lib/error-copy";
import { kitchenSearch } from "../../../../lib/kitchen/schemas";
import { dayListFn } from "../../../../lib/menu/menu.fns";
import type { DayWarning } from "../../../../lib/menu/service";
import { fromIso, PORTIONS, TIER_OF } from "../../../../lib/plan-builder";

export const Route = createFileRoute("/app/staff/kitchen/labels")({
  validateSearch: kitchenSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => dayListFn({ data: deps }),
  pendingComponent: () => <ListSkeleton />,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: DayListPage,
});

const fullDay = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const tierLabel = (tier: string) => PORTIONS.find((p) => TIER_OF[p.id] === tier)?.label ?? tier;
const sizeOf = (o: { planName: string; tier: string }) => `${o.planName} · ${tierLabel(o.tier)}`;
const WARNING: Record<DayWarning["reason"], (meal: string | null) => string> = {
  no_meal_size: () => "the order has no meal size",
  not_released: () => "the week is not released",
  no_item: (meal) => `the meal size has no item for ${meal}`,
  no_dish: (meal) => `no dish for ${meal}`,
};

// A dish or customer with the detail under it, so three columns carry everything on a phone and on paper.
function Two({ top, sub }: { top: string; sub: string }) {
  return (
    <span className="grid whitespace-normal">
      <span className="font-medium">{top}</span>
      <span className="text-xs text-muted-foreground">{sub}</span>
    </span>
  );
}

function DayListPage() {
  const list = Route.useLoaderData();
  return (
    <>
      <PageHeader
        crumbs={[{ label: "Kitchen", to: "/app/staff/kitchen" }, { label: "Daily labels" }]}
        actions={
          list ? (
            <Button variant="outline" className="print:hidden" onClick={() => window.print()} prefix={<PrinterIcon />}>
              Print
            </Button>
          ) : undefined
        }
      />
      {list ? <DayList /> : <DeniedState />}
    </>
  );
}

function DayList() {
  const list = Route.useLoaderData()!;
  const meal = new Map(list.rows.map((r) => [r.category, r.categoryLabel]));
  return (
    <div className="grid grid-cols-1 gap-4 pb-8">
      <div className="grid gap-2 px-4">
        <DateNav to="/app/staff/kitchen/labels" date={list.date} step={1} noun="day" currentLabel="Today" />
        <h2 className="text-base font-semibold">{fullDay.format(fromIso(list.date))}</h2>
        {list.released ? null : (
          <p role="status" className="text-sm text-warn">
            This week is not released, so no dishes are listed.{" "}
            <ConsoleLink to="/app/staff/kitchen" search={{ date: list.date }} className={`${LINK} print:hidden`}>
              Open the week
            </ConsoleLink>
          </p>
        )}
      </div>

      {list.warnings.length ? (
        <section aria-label="Orders with no meal" className="mx-4 grid gap-2 rounded-xl border bg-card p-4 text-sm">
          <p className="font-medium text-warn">Check these orders before packing</p>
          <ul className="grid gap-1">
            {list.warnings.map((w) => (
              <li key={`${w.orderId}-${w.reason}-${w.category}`}>
                {w.customerName ?? "Name hidden"} ({sizeOf(w)}): {WARNING[w.reason](w.categoryLabel)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {list.rows.length ? (
        <>
          <section aria-labelledby="totals" className="grid grid-cols-1 gap-2">
            <h3 id="totals" className="px-4 text-sm font-medium">
              To cook
            </h3>
            <Panel>
              <ResourceTable
                label="Totals per dish"
                rows={list.totals}
                rowKey={(t) => `${t.category}-${t.dishId}`}
                empty="Nothing to cook."
                columns={[
                  { header: "Dish", cell: (t) => <Two top={t.name} sub={meal.get(t.category) ?? t.category} /> },
                  { header: "Portions", numeric: true, cell: (t) => t.portions },
                  { header: "Grams", numeric: true, cell: (t) => `${t.grams} g` },
                ]}
              />
            </Panel>
          </section>
          <section aria-labelledby="pack" className="grid grid-cols-1 gap-2">
            <h3 id="pack" className="px-4 text-sm font-medium">
              To pack
            </h3>
            <Panel>
              <ResourceTable
                label="Meals per order"
                rows={list.rows.map((r, i) => ({ ...r, i }))}
                rowKey={(r) => String(r.i)}
                empty="Nothing to pack."
                columns={[
                  { header: "Customer", cell: (r) => <Two top={r.customerName ?? "Name hidden"} sub={sizeOf(r)} /> },
                  { header: "Dish", cell: (r) => <Two top={r.dishName} sub={r.categoryLabel} /> },
                  { header: "Grams", numeric: true, cell: (r) => `${r.grams} g` },
                ]}
              />
            </Panel>
          </section>
        </>
      ) : list.warnings.length ? null : (
        <Panel>
          <EmptyState icon={TruckIcon} title="No deliveries on this day" />
        </Panel>
      )}
    </div>
  );
}
