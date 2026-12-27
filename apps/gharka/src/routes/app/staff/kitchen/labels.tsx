import { Button } from "@foundry/ui/admin/button";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { MultiSelectContent, MultiSelectRoot, MultiSelectRow, MultiSelectTrigger } from "@foundry/ui/admin/multi-select";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { SearchTabs } from "@foundry/ui/admin/search-tabs";
import { Select } from "@foundry/ui/admin/select";
import { SearchInput, Toolbar } from "@foundry/ui/admin/toolbar";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { Columns3Icon, SearchXIcon, TruckIcon } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { DateNav } from "../../../../components/kitchen/date-nav";
import { downloadCsv, downloadXlsx, ExportMenu, PrintLabelsMenu, type Sheet } from "../../../../components/kitchen/label-print";
import { LINK } from "../../../../components/link-class";
import { EmptyState } from "../../../../components/page/empty-state";
import { PageHeader } from "../../../../components/shell/page-header";
import { errorText } from "../../../../lib/error-copy";
import { LABEL_SORTS, LABEL_VIEWS, type LabelSort, type LabelView, labelsSearch } from "../../../../lib/kitchen/schemas";
import { dayListFn } from "../../../../lib/menu/menu.fns";
import type { DayList, DayRow, DayWarning } from "../../../../lib/menu/service";
import { fromIso } from "../../../../lib/plan-builder";

const VIEW_LABEL: Record<LabelView, string> = { orders: "Ordered meal plans", kitchen: "Kitchen counts" };
const SORT_LABEL: Record<LabelSort, string> = { slot: "Delivery time", customer: "Customer", area: "Area", plan: "Meal plan" };

export const Route = createFileRoute("/app/staff/kitchen/labels")({
  validateSearch: labelsSearch,
  // Only the date loads data: tabs, search and sorting work on the day list already in hand.
  loaderDeps: ({ search }) => ({ date: search.date }),
  loader: ({ deps }) => dayListFn({ data: deps }),
  pendingComponent: () => (
    <>
      <PageHeader crumbs={[{ label: "Kitchen", to: "/app/staff/kitchen" }, { label: "Daily labels" }]} />
      <PageLoading layout="list" className="px-4 pb-4" />
    </>
  ),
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

/** One order's day: who, where, and its meals in menu order. One bag each. */
type Pack = Omit<DayRow, "category" | "categoryLabel" | "dishId" | "code" | "dishName" | "grams"> & { items: { category: string; label: string; code: string; dish: string; grams: number }[] };

function packsOf(rows: DayRow[]): Pack[] {
  const byOrder = new Map<string, Pack>();
  for (const { category, categoryLabel, dishId: _d, code, dishName, grams, ...who } of rows) {
    const pack = byOrder.get(who.orderId) ?? { ...who, items: [] };
    pack.items.push({ category, label: categoryLabel, code, dish: dishName, grams });
    byOrder.set(who.orderId, pack);
  }
  return [...byOrder.values()];
}

/** "Breakfast, Lunch, 2x Snack": repeats counted, first-seen order kept. */
function counted(values: string[]) {
  const n = new Map<string, number>();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].map(([v, c]) => (c > 1 ? `${c}x ${v}` : v)).join(", ");
}

// No slot, no name: those go last whatever the sort.
const byText = (f: (p: Pack) => string | null | undefined) => (a: Pack, b: Pack) => (f(a) ?? "~").localeCompare(f(b) ?? "~");
const SORTERS: Record<LabelSort, (a: Pack, b: Pack) => number> = {
  slot: (a, b) => byText((p) => p.deliverySlot)(a, b) || byText(placeOf)(a, b) || byText((p) => p.customerName)(a, b),
  customer: (a, b) => byText((p) => p.customerName)(a, b),
  area: (a, b) => byText(placeOf)(a, b) || byText((p) => p.deliverySlot)(a, b) || byText((p) => p.customerName)(a, b),
  plan: (a, b) => byText(sizeOf)(a, b) || byText((p) => p.customerName)(a, b),
};

/** A column on screen and in the export: `text` is the plain value the sheet gets. */
type PackColumn = { id: string; header: string; text: (p: Pack, n: number) => string | number; cell?: (p: Pack, n: number) => ReactNode };

const muted = (text: string) => <span className="text-muted-foreground">{text}</span>;
const PACK_COLUMNS: PackColumn[] = [
  { id: "n", header: "#", text: (_p, n) => n, cell: (_p, n) => <span className="tabular-nums text-muted-foreground">{n}</span> },
  { id: "id", header: "Order ID", text: (p) => p.orderId.slice(-8).toUpperCase(), cell: (p) => <span className="font-mono text-xs">{p.orderId.slice(-8).toUpperCase()}</span> },
  { id: "customer", header: "Customer", text: (p) => p.customerName ?? "", cell: (p) => <span className="font-medium">{p.customerName ?? "Name hidden"}</span> },
  { id: "phone", header: "Phone", text: (p) => p.phone ?? "", cell: (p) => p.phone ?? muted("None") },
  { id: "address", header: "Address", text: (p) => [p.address, placeOf(p)].filter(Boolean).join(", "), cell: (p) => <span className="whitespace-normal">{[p.address, placeOf(p)].filter(Boolean).join(", ")}</span> },
  { id: "area", header: "Area", text: placeOf },
  { id: "slot", header: "Delivery time", text: (p) => p.deliverySlot?.replace("-", " – ") ?? "", cell: (p) => (p.deliverySlot ? <span className="tabular-nums">{p.deliverySlot.replace("-", " – ")}</span> : muted("No slot")) },
  { id: "plan", header: "Meal plan", text: (p) => p.planName, cell: (p) => p.planName || muted("None") },
  { id: "size", header: "Meal size", text: (p) => p.sizeName, cell: (p) => p.sizeName || muted("None") },
  { id: "types", header: "Meal types", text: (p) => counted(p.items.map((i) => i.label)), cell: (p) => <span className="whitespace-normal">{counted(p.items.map((i) => i.label))}</span> },
  {
    id: "meals",
    header: "Meals",
    text: (p) => p.items.map((i) => `${i.label}: ${i.code} ${i.dish} (${i.grams} g)`).join("; "),
    cell: (p) => (
      <span className="grid gap-1 whitespace-normal">
        {p.items.map((i, k) => (
          <span key={`${i.category}-${k}`}>
            <span className="font-medium">{i.label}:</span> <span className="font-semibold">{i.code}</span> {i.dish} <span className="text-xs text-muted-foreground tabular-nums">{i.grams} g</span>
          </span>
        ))}
      </span>
    ),
  },
  { id: "codes", header: "Dish codes", text: (p) => counted(p.items.map((i) => i.code)), cell: (p) => <span className="font-semibold">{counted(p.items.map((i) => i.code))}</span> },
  { id: "count", header: "Count", text: (p) => p.items.length, cell: (p) => <span className="font-semibold tabular-nums">{p.items.length}</span> },
  { id: "dietary", header: "Exclusions", text: (p) => p.dietary ?? "", cell: (p) => (p.dietary ? <span className="whitespace-normal">{p.dietary}</span> : muted("None")) },
  { id: "notes", header: "Notes", text: (p) => p.notes ?? "", cell: (p) => (p.notes ? <span className="whitespace-normal">{p.notes}</span> : muted("None")) },
];
const DEFAULT_COLUMNS = ["customer", "address", "slot", "plan", "size", "types", "meals", "dietary", "count"];
const COLUMNS_KEY = "gharka.packing.columns.v2";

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

const rowsOf = (packs: Pack[], columns: PackColumn[]) => packs.map((p, i) => Object.fromEntries(columns.map((c) => [c.header, c.text(p, i + 1)])));
const kitchenSheet = (list: DayList): Sheet => ({ name: "Kitchen counts", rows: list.rows.map((r) => ({ Meal: r.categoryLabel, Code: r.code, Dish: r.dishName, Size: sizeOf(r), Grams: r.grams })) });

function DayListPage() {
  const list = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const view: LabelView = search.view ?? "orders";
  const q = search.q ?? "";
  const sort: LabelSort = search.sort ?? "slot";
  const cols = useColumns();
  // Without kitchen:labels the server sends no names or addresses, so only kitchen counts make sense.
  const named = !!list?.rows.some((r) => r.customerName !== null);
  const all = useMemo(() => (list ? packsOf(list.rows) : []), [list]);
  // Search and sort drive the table, the labels and the export alike: what you see is what you print.
  const packs = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const hit = needle ? all.filter((p) => [p.orderId, p.customerName, p.phone, p.area, p.emirate, p.address, p.planName, p.sizeName].some((v) => v?.toLowerCase().includes(needle))) : all;
    return [...hit].sort(SORTERS[sort]);
  }, [all, q, sort]);
  const position = useMemo(() => new Map(packs.map((p, i) => [p.orderId, i + 1])), [packs]);
  const visible = PACK_COLUMNS.filter((c) => cols.shown.includes(c.id));
  const setSearch = (patch: { q?: string; sort?: LabelSort }) => void navigate({ search: (s) => ({ ...s, ...patch }), replace: true });

  const exports = list
    ? named
      ? [
          { label: "Shown columns to XLS", run: () => void downloadXlsx(`meal-plans-${list.date}.xlsx`, [{ name: "Ordered meal plans", rows: rowsOf(packs, visible) }]) },
          { label: "Shown columns to CSV", run: () => downloadCsv(`meal-plans-${list.date}.csv`, rowsOf(packs, visible)) },
          { label: "All columns to XLS", run: () => void downloadXlsx(`meal-plans-all-${list.date}.xlsx`, [{ name: "Ordered meal plans", rows: rowsOf(packs, PACK_COLUMNS) }]) },
          { label: "Kitchen counts to XLS", run: () => void downloadXlsx(`kitchen-counts-${list.date}.xlsx`, [kitchenSheet(list)]) },
          { label: "Whole day to XLS (all sheets)", run: () => void downloadXlsx(`daily-labels-${list.date}.xlsx`, [{ name: "Ordered meal plans", rows: rowsOf(packs, PACK_COLUMNS) }, kitchenSheet(list)]) },
        ]
      : [{ label: "Kitchen counts to XLS", run: () => void downloadXlsx(`kitchen-counts-${list.date}.xlsx`, [kitchenSheet(list)]) }]
    : [];

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Kitchen", to: "/app/staff/kitchen" }, { label: "Daily labels" }]}
        actions={
          list ? (
            <div className="flex gap-2 print:hidden">
              {named ? <PrintLabelsMenu packs={packs} date={list.date} /> : null}
              <ExportMenu options={exports} />
            </div>
          ) : undefined
        }
      />
      {!list ? (
        <DeniedState />
      ) : (
        <div className="grid grid-cols-1 gap-4 pb-8">
          <div className="grid gap-2 px-4 print:hidden">
            <DateNav to="/app/staff/kitchen/labels" date={list.date} step={1} noun="day" currentLabel="Today" />
            <h2 className="text-base font-semibold">{fullDay.format(fromIso(list.date))}</h2>
            {list.released ? null : (
              <p role="status" className="text-sm text-warn">
                This week is not released, so no dishes are listed.{" "}
                <ConsoleLink to="/app/staff/kitchen" search={{ view: "day", date: list.date }} className={LINK}>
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
            <SearchTabs param="view" tabs={LABEL_VIEWS.filter((v) => named || v === "kitchen").map((v) => ({ value: v, label: VIEW_LABEL[v], count: v === "orders" ? all.length : list.totals.length }))} />
          </div>

          {!list.rows.length ? (
            list.warnings.length ? null : (
              <Panel>
                <EmptyState icon={TruckIcon} title="No deliveries on this day" />
              </Panel>
            )
          ) : view === "kitchen" || !named ? (
            <KitchenCounts list={list} />
          ) : (
            <div className="grid gap-3">
              <div className="print:hidden">
                <Toolbar search={<SearchInput value={q} onChange={(v) => setSearch({ q: v || undefined })} placeholder="Order ID, customer, phone, area" />}>
                  <Select aria-label="Sort by" value={sort} onChange={(v) => setSearch({ sort: v as LabelSort })}>
                    {LABEL_SORTS.map((s) => (
                      <option key={s} value={s}>
                        Sort: {SORT_LABEL[s]}
                      </option>
                    ))}
                  </Select>
                  <MultiSelectRoot>
                    <MultiSelectTrigger>
                      <Columns3Icon className="inline size-4" /> Columns {cols.shown.length}/{PACK_COLUMNS.length}
                    </MultiSelectTrigger>
                    <MultiSelectContent align="end">
                      {PACK_COLUMNS.map((c) => (
                        <MultiSelectRow
                          key={c.id}
                          name={c.header === "#" ? "Number" : c.header}
                          checked={cols.shown.includes(c.id)}
                          onChange={() => cols.toggle(c.id)}
                          onSelectOnly={() => cols.only(c.id)}
                          onSelectAll={cols.all}
                          selectedCount={cols.shown.length}
                          totalCount={PACK_COLUMNS.length}
                        />
                      ))}
                    </MultiSelectContent>
                  </MultiSelectRoot>
                </Toolbar>
              </div>
              <Panel>
                {!visible.length ? (
                  <EmptyState icon={Columns3Icon} title="No columns shown" action={<Button variant="outline" onClick={cols.all}>Show all columns</Button>} />
                ) : packs.length ? (
                  <ResourceTable
                    label="Ordered meal plans"
                    rows={packs}
                    rowKey={(p) => p.orderId}
                    empty="Nothing to pack."
                    columns={visible.map((c) => ({ header: c.header, cell: (p: Pack) => (c.cell ?? c.text)(p, position.get(p.orderId) ?? 0) }))}
                  />
                ) : (
                  <EmptyState icon={SearchXIcon} title="No orders match that search" action={<Button variant="outline" onClick={() => setSearch({ q: undefined })}>Clear search</Button>} />
                )}
              </Panel>
            </div>
          )}
        </div>
      )}
    </>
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
