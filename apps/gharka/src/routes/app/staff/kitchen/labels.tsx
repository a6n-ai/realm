import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { SearchTabs } from "@foundry/ui/admin/search-tabs";
import { SearchInput, Toolbar } from "@foundry/ui/admin/toolbar";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { PrinterIcon, TagIcon, TruckIcon, UtensilsCrossedIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { DateNav } from "../../../../components/kitchen/date-nav";
import { LINK } from "../../../../components/link-class";
import { EmptyState } from "../../../../components/page/empty-state";
import { PageHeader } from "../../../../components/shell/page-header";
import { errorText } from "../../../../lib/error-copy";
import { LABEL_VIEWS, type LabelView, labelsSearch } from "../../../../lib/kitchen/schemas";
import { dayListFn } from "../../../../lib/menu/menu.fns";
import type { DayList, DayRow, DayWarning } from "../../../../lib/menu/service";
import { fromIso } from "../../../../lib/plan-builder";

const VIEWS = LABEL_VIEWS;
type View = LabelView;
const VIEW_LABEL: Record<View, string> = { kitchen: "Kitchen counts", packing: "Packing sheet", deliveries: "Deliveries", labels: "Labels" };

export const Route = createFileRoute("/app/staff/kitchen/labels")({
  validateSearch: labelsSearch,
  // The tab is not a dependency: every tab reads the same day list, so switching tabs does not reload it.
  loaderDeps: ({ search }) => ({ date: search.date }),
  loader: ({ deps }) => dayListFn({ data: deps }),
  pendingComponent: () => <ListSkeleton />,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: DayListPage,
});

const fullDay = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const sizeOf = (o: { planName: string; sizeName: string }) => [o.planName, o.sizeName].filter(Boolean).join(" · ");
const placeOf = (o: { area: string | null; emirate: string | null }) => [o.area, o.emirate].filter(Boolean).join(", ") || "No area";
const WARNING: Record<DayWarning["reason"], (meal: string | null) => string> = {
  no_meal_size: () => "the order has no meal size",
  not_released: () => "the week is not released",
  no_item: (meal) => `the meal size has no item for ${meal}`,
  no_dish: (meal) => `no dish for ${meal}`,
};

/** One order's day: who, where, and its meals in menu order. One label each. */
type Pack = Omit<DayRow, "category" | "categoryLabel" | "dishId" | "code" | "dishName" | "grams"> & { items: { category: string; label: string; dish: string; grams: number }[] };

function packsOf(rows: DayRow[]): Pack[] {
  const byOrder = new Map<string, Pack>();
  for (const { category, categoryLabel, dishId: _d, code: _c, dishName, grams, ...who } of rows) {
    const pack = byOrder.get(who.orderId) ?? { ...who, items: [] };
    pack.items.push({ category, label: categoryLabel, dish: dishName, grams });
    byOrder.set(who.orderId, pack);
  }
  // Packed and loaded by place, so a driver's bags sit together.
  return [...byOrder.values()].sort((a, b) => placeOf(a).localeCompare(placeOf(b)) || (a.customerName ?? "").localeCompare(b.customerName ?? ""));
}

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
      {list ? <DayView list={list} /> : <DeniedState />}
    </>
  );
}

function DayView({ list }: { list: DayList }) {
  const view: View = Route.useSearch().view ?? "kitchen";
  const packs = useMemo(() => packsOf(list.rows), [list.rows]);
  // Without kitchen:labels the server sends no names or addresses, so there is nothing to put on a label.
  const named = list.rows.some((r) => r.customerName !== null);
  const counts: Record<View, number> = { kitchen: list.totals.length, packing: packs.length, deliveries: packs.length, labels: packs.length };
  return (
    <div className="grid grid-cols-1 gap-4 pb-8">
      <div className="grid gap-2 px-4 print:hidden">
        <DateNav to="/app/staff/kitchen/labels" date={list.date} step={1} noun="day" currentLabel="Today" />
        <h2 className="text-base font-semibold">{fullDay.format(fromIso(list.date))}</h2>
        {list.released ? null : (
          <p role="status" className="text-sm text-warn">
            This week is not released, so no dishes are listed.{" "}
            <ConsoleLink to="/app/staff/kitchen" search={{ date: list.date }} className={LINK}>
              Open the week
            </ConsoleLink>
          </p>
        )}
      </div>

      {list.warnings.length ? (
        <section aria-label="Orders with no meal" className="mx-4 grid gap-2 rounded-xl border bg-card p-4 text-sm print:hidden">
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

      <div className="print:hidden">
        <SearchTabs param="view" tabs={VIEWS.filter((v) => named || v === "kitchen").map((v) => ({ value: v, label: VIEW_LABEL[v], count: counts[v] }))} />
      </div>

      {!list.rows.length ? (
        list.warnings.length ? null : (
          <Panel>
            <EmptyState icon={TruckIcon} title="No deliveries on this day" />
          </Panel>
        )
      ) : view === "kitchen" || !named ? (
        <KitchenCounts list={list} />
      ) : view === "packing" ? (
        <PackingSheet packs={packs} />
      ) : view === "deliveries" ? (
        <Deliveries packs={packs} />
      ) : (
        <Labels packs={packs} date={list.date} />
      )}
    </div>
  );
}

/** What to cook: one card per meal, each dish with its portions per size and its grams. */
function KitchenCounts({ list }: { list: DayList }) {
  const meals = useMemo(() => {
    const out = new Map<string, { label: string; dishes: Map<string, { name: string; portions: number; grams: number; sizes: Map<string, number> }> }>();
    for (const r of list.rows) {
      const meal = out.get(r.category) ?? { label: r.categoryLabel, dishes: new Map() };
      const dish = meal.dishes.get(r.dishId) ?? { name: r.dishName, portions: 0, grams: 0, sizes: new Map() };
      dish.portions += 1;
      dish.grams = Math.round((dish.grams + r.grams) * 10) / 10;
      const size = r.sizeName || r.tier;
      dish.sizes.set(size, (dish.sizes.get(size) ?? 0) + 1);
      meal.dishes.set(r.dishId, dish);
      out.set(r.category, meal);
    }
    return [...out.entries()];
  }, [list.rows]);
  return (
    <div className="grid items-start gap-4 px-4 md:grid-cols-2 xl:grid-cols-3">
      {meals.map(([key, meal]) => {
        const dishes = [...meal.dishes.values()];
        const portions = dishes.reduce((n, d) => n + d.portions, 0);
        const grams = dishes.reduce((n, d) => n + d.grams, 0);
        return (
          <section key={key} aria-label={meal.label} className="overflow-hidden rounded-xl border bg-card">
            <div className="flex items-baseline justify-between gap-3 border-b px-4 py-3">
              <h3 className="text-base font-semibold">{meal.label}</h3>
              <p className="text-sm text-muted-foreground tabular-nums">
                <span className="text-lg font-semibold text-foreground">{portions}</span> portions · {(grams / 1000).toFixed(1)} kg
              </p>
            </div>
            <ul className="divide-y">
              {dishes.map((d) => (
                <li key={d.name} className="grid gap-2 px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 truncate text-sm font-medium">{d.name}</p>
                    <p className="shrink-0 text-xs text-muted-foreground tabular-nums">{d.grams.toLocaleString()} g</p>
                  </div>
                  <dl className="flex flex-wrap gap-2">
                    {[...d.sizes.entries()].map(([size, n]) => (
                      <div key={size} className="flex min-w-16 flex-col rounded-md bg-muted px-2.5 py-1.5">
                        <dt className="text-xs text-muted-foreground">{size}</dt>
                        <dd className="text-xl leading-tight font-semibold tabular-nums">{n}</dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** What goes in each bag: one row per order, one column per meal. */
function PackingSheet({ packs }: { packs: Pack[] }) {
  const meals = useMemo(() => {
    const seen = new Map<string, string>();
    for (const p of packs) for (const i of p.items) if (!seen.has(i.category)) seen.set(i.category, i.label);
    return [...seen.entries()];
  }, [packs]);
  return (
    <Panel>
      <ResourceTable
        label="Packing sheet"
        rows={packs}
        rowKey={(p) => p.orderId}
        empty="Nothing to pack."
        columns={[
          { header: "Customer", cell: (p) => <Two top={p.customerName ?? "Name hidden"} sub={sizeOf(p)} /> },
          ...meals.map(([category, label]) => ({
            header: label,
            cell: (p: Pack) => {
              const item = p.items.find((i) => i.category === category);
              return item ? <Two top={item.dish} sub={`${item.grams} g`} /> : <span className="text-muted-foreground">None</span>;
            },
          })),
        ]}
      />
    </Panel>
  );
}

/** Where the bags go, grouped by place so they can be loaded together. */
function Deliveries({ packs }: { packs: Pack[] }) {
  const places = useMemo(() => {
    const out = new Map<string, number>();
    for (const p of packs) out.set(placeOf(p), (out.get(placeOf(p)) ?? 0) + 1);
    return [...out.entries()].sort((a, b) => b[1] - a[1]);
  }, [packs]);
  return (
    <div className="grid gap-3">
      <div className="grid gap-2 px-4">
        <p className="text-sm font-medium">Bags per area</p>
        <div className="flex flex-wrap gap-2">
          {places.map(([place, n]) => (
            <Badge key={place} variant="gray">
              {place} <span className="font-semibold tabular-nums">{n}</span>
            </Badge>
          ))}
        </div>
      </div>
      <Panel>
        <ResourceTable
          label="Deliveries"
          rows={packs}
          rowKey={(p) => p.orderId}
          empty="Nothing to deliver."
          columns={[
            { header: "Customer", cell: (p) => <Two top={p.customerName ?? "Name hidden"} sub={p.phone ?? "No phone"} /> },
            { header: "Area", cell: (p) => placeOf(p) },
            { header: "Address", secondary: true, cell: (p) => <span className="whitespace-normal">{p.address ?? "No address"}</span> },
            { header: "Meals", numeric: true, cell: (p) => p.items.length },
            { header: "Notes", secondary: true, cell: (p) => <span className="whitespace-normal">{p.notes ?? ""}</span> },
          ]}
        />
      </Panel>
    </div>
  );
}

/** One label per bag. On paper: two across, five down, on A4. */
function Labels({ packs, date }: { packs: Pack[]; date: string }) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const shown = needle ? packs.filter((p) => [p.customerName, p.phone, p.area, p.emirate, p.address, p.planName].some((v) => v?.toLowerCase().includes(needle))) : packs;
  return (
    <div className="grid gap-3">
      <div className="print:hidden">
        <Toolbar search={<SearchInput value={q} onChange={setQ} placeholder="Search customer, phone, area" />} />
      </div>
      {shown.length ? (
        <div className="grid gap-3 px-4 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-2 print:gap-0 print:px-0">
          {shown.map((p) => (
            <article key={p.orderId} className="grid content-start gap-2 rounded-xl border bg-card p-3 print:h-[55mm] print:break-inside-avoid print:overflow-hidden print:rounded-none print:border-dashed">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{p.customerName}</p>
                  <p className="truncate text-xs text-muted-foreground">{sizeOf(p)}</p>
                </div>
                <Badge variant="gray" size="sm">
                  {placeOf(p)}
                </Badge>
              </div>
              <ul className="grid gap-0.5 text-xs">
                {p.items.map((i) => (
                  <li key={i.category}>
                    <span className="text-muted-foreground">{i.label}:</span> {i.dish}
                  </li>
                ))}
              </ul>
              {p.dietary ? <p className="text-xs font-medium">Dietary: {p.dietary}</p> : null}
              {p.notes ? <p className="text-xs">Note: {p.notes}</p> : null}
              <p className="mt-auto text-xs text-muted-foreground">
                {date} · {p.address ?? "No address"}
                {p.phone ? ` · ${p.phone}` : ""}
              </p>
            </article>
          ))}
        </div>
      ) : (
        <Panel>
          <EmptyState icon={needle ? TagIcon : UtensilsCrossedIcon} title={needle ? "No labels match that search" : "No labels for this day"} />
        </Panel>
      )}
    </div>
  );
}
