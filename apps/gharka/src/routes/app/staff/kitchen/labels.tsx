import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { MultiSelectContent, MultiSelectRoot, MultiSelectRow, MultiSelectTrigger } from "@foundry/ui/admin/multi-select";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { SearchTabs } from "@foundry/ui/admin/search-tabs";
import { SearchInput, Toolbar } from "@foundry/ui/admin/toolbar";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { Columns3Icon, TagIcon, TruckIcon, UtensilsCrossedIcon } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { ExportMenu, PrintLabelsMenu, type Sheet } from "../../../../components/kitchen/label-print";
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
type Pack = Omit<DayRow, "category" | "categoryLabel" | "dishId" | "code" | "dishName" | "grams"> & { items: { category: string; label: string; code: string; dish: string; grams: number }[] };

function packsOf(rows: DayRow[]): Pack[] {
  const byOrder = new Map<string, Pack>();
  for (const { category, categoryLabel, dishId: _d, code, dishName, grams, ...who } of rows) {
    const pack = byOrder.get(who.orderId) ?? { ...who, items: [] };
    pack.items.push({ category, label: categoryLabel, code, dish: dishName, grams });
    byOrder.set(who.orderId, pack);
  }
  // Packed and loaded by slot, then place, so each run's bags sit together. No slot goes last.
  const slotOf = (p: Pack) => p.deliverySlot ?? "~";
  return [...byOrder.values()].sort((a, b) => slotOf(a).localeCompare(slotOf(b)) || placeOf(a).localeCompare(placeOf(b)) || (a.customerName ?? "").localeCompare(b.customerName ?? ""));
}

// Every view as its own sheet; names and addresses only when the server sent them.
function sheetsOf(list: DayList, packs: Pack[], named: boolean): Sheet[] {
  const kitchen: Sheet = { name: "Kitchen counts", rows: list.rows.map((r) => ({ Meal: r.categoryLabel, Code: r.code, Dish: r.dishName, Size: sizeOf(r), Grams: r.grams })) };
  if (!named) return [kitchen];
  return [
    kitchen,
    {
      name: "Packing sheet",
      rows: packs.map((p, i) => ({ "#": i + 1, Customer: p.customerName ?? "", Phone: p.phone ?? "", Address: [p.address, placeOf(p)].filter(Boolean).join(", "), Plan: p.planName, Size: p.sizeName, Meals: p.items.map((m) => `${m.label}: ${m.dish} (${m.grams} g)`).join("; "), Count: p.items.length, Exclusions: p.dietary ?? "", Notes: p.notes ?? "" })),
    },
    { name: "Deliveries", rows: packs.map((p) => ({ Customer: p.customerName ?? "", Phone: p.phone ?? "", Area: placeOf(p), Address: p.address ?? "", Meals: p.items.length, Notes: p.notes ?? "" })) },
  ];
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
  const packs = useMemo(() => (list ? packsOf(list.rows) : []), [list]);
  const named = !!list?.rows.some((r) => r.customerName !== null);
  return (
    <>
      <PageHeader
        crumbs={[{ label: "Kitchen", to: "/app/staff/kitchen" }, { label: "Daily labels" }]}
        actions={
          list ? (
            <div className="flex gap-2 print:hidden">
              {named ? <PrintLabelsMenu packs={packs} date={list.date} /> : null}
              <ExportMenu date={list.date} sheets={() => sheetsOf(list, packs, named)} />
            </div>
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

/** What goes in each bag: one row per order, with the columns the packer picks. */
type PackColumn = { id: string; header: string; cell: (p: Pack, n: number) => ReactNode };

const muted = (text: string) => <span className="text-muted-foreground">{text}</span>;
const PACK_COLUMNS: PackColumn[] = [
  { id: "n", header: "#", cell: (_p, n) => <span className="tabular-nums text-muted-foreground">{n}</span> },
  { id: "customer", header: "Customer", cell: (p) => <span className="font-medium">{p.customerName ?? "Name hidden"}</span> },
  { id: "phone", header: "Phone", cell: (p) => p.phone ?? muted("None") },
  { id: "slot", header: "Delivery time", cell: (p) => (p.deliverySlot ? <span className="tabular-nums">{p.deliverySlot.replace("-", " – ")}</span> : muted("No slot")) },
  { id: "address", header: "Address", cell: (p) => <span className="whitespace-normal">{[p.address, placeOf(p)].filter(Boolean).join(", ")}</span> },
  { id: "plan", header: "Meal plan", cell: (p) => p.planName || muted("None") },
  { id: "size", header: "Meal size", cell: (p) => p.sizeName || muted("None") },
  { id: "types", header: "Meal types", cell: (p) => <span className="whitespace-normal">{p.items.map((i) => i.label).join(", ")}</span> },
  {
    id: "meals",
    header: "Meals",
    cell: (p) => (
      <span className="grid gap-1 whitespace-normal">
        {p.items.map((i) => (
          <span key={i.category}>
            <span className="font-medium">{i.label}:</span> {i.dish} <span className="text-xs text-muted-foreground tabular-nums">{i.grams} g</span>
          </span>
        ))}
      </span>
    ),
  },
  { id: "count", header: "Count", cell: (p) => <span className="font-semibold tabular-nums">{p.items.length}</span> },
  { id: "dietary", header: "Exclusions", cell: (p) => (p.dietary ? <span className="whitespace-normal">{p.dietary}</span> : muted("None")) },
  { id: "notes", header: "Notes", cell: (p) => (p.notes ? <span className="whitespace-normal">{p.notes}</span> : muted("None")) },
];
const DEFAULT_COLUMNS = ["n", "customer", "slot", "address", "plan", "size", "types", "meals", "count", "dietary"];
const COLUMNS_KEY = "gharka.packing.columns";

// The choice is per device: each packing station keeps the columns it prints.
function useColumns() {
  const [shown, setShown] = useState<string[]>(() => {
    if (typeof window === "undefined") return DEFAULT_COLUMNS;
    try {
      const saved = JSON.parse(window.localStorage.getItem(COLUMNS_KEY) ?? "null");
      return Array.isArray(saved) ? saved.filter((id) => PACK_COLUMNS.some((c) => c.id === id)) : DEFAULT_COLUMNS;
    } catch {
      return DEFAULT_COLUMNS;
    }
  });
  const save = (next: string[]) => {
    setShown(next);
    window.localStorage.setItem(COLUMNS_KEY, JSON.stringify(next));
  };
  const toggle = (id: string) => save(shown.includes(id) ? shown.filter((x) => x !== id) : [...shown, id]);
  return { shown, toggle, only: (id: string) => save([id]), all: () => save(PACK_COLUMNS.map((c) => c.id)) };
}

function PackingSheet({ packs }: { packs: Pack[] }) {
  const { shown, toggle, only, all } = useColumns();
  const index = useMemo(() => new Map(packs.map((p, i) => [p.orderId, i + 1])), [packs]);
  const columns = PACK_COLUMNS.filter((c) => shown.includes(c.id)).map((c) => ({ header: c.header, cell: (p: Pack) => c.cell(p, index.get(p.orderId) ?? 0) }));
  return (
    <div className="grid gap-3">
      <div className="flex justify-end print:hidden">
        <MultiSelectRoot>
          <MultiSelectTrigger>
            <Columns3Icon className="inline size-4" /> Columns {shown.length}/{PACK_COLUMNS.length}
          </MultiSelectTrigger>
          <MultiSelectContent align="end">
            {PACK_COLUMNS.map((c) => (
              <MultiSelectRow
                key={c.id}
                name={c.header === "#" ? "Number" : c.header}
                checked={shown.includes(c.id)}
                onChange={() => toggle(c.id)}
                onSelectOnly={() => only(c.id)}
                onSelectAll={all}
                selectedCount={shown.length}
                totalCount={PACK_COLUMNS.length}
              />
            ))}
          </MultiSelectContent>
        </MultiSelectRoot>
      </div>
      <Panel>
        {columns.length ? (
          <ResourceTable label="Packing sheet" rows={packs} rowKey={(p) => p.orderId} empty="Nothing to pack." columns={columns} />
        ) : (
          <EmptyState icon={Columns3Icon} title="No columns shown" action={<Button variant="outline" onClick={all}>Show all columns</Button>} />
        )}
      </Panel>
    </div>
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
