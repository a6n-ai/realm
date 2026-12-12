import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { FilterMenu } from "@foundry/ui/admin/filter-menu";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Pager } from "@foundry/ui/admin/pager";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { useConsoleRouter } from "@foundry/ui/admin/router";
import { SearchTabs } from "@foundry/ui/admin/search-tabs";
import { SearchInput, Toolbar } from "@foundry/ui/admin/toolbar";
import { useUrlFilter } from "@foundry/ui/admin/use-url-filter";
import { Button } from "@foundry/ui/admin/button";
import { Input } from "@foundry/ui/admin/input";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { ListFilterIcon, PlusIcon, UtensilsIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Field } from "../../../../../components/customers/forms";
import { DishDialog } from "../../../../../components/kitchen/dish-dialog";
import { VegMark } from "../../../../../components/kitchen/format";
import { EmptyState } from "../../../../../components/page/empty-state";
import { FormDialog } from "../../../../../components/page/form-dialog";
import { Panel } from "@foundry/ui/admin/panel";
import { usePaged } from "../../../../../components/page/paging";
import { RowActions, StatusBadge } from "../../../../../components/page/row-actions";
import { catalogDishesFn, catalogPlansFn, setActiveFn, updateCategoryFn } from "../../../../../lib/catalog/catalog.fns";
import type { CatalogDishRow, CategoryRow, StaffPlanRow } from "../../../../../lib/catalog/service";
import { errorText } from "../../../../../lib/error-copy";

type Search = { tab?: "categories"; page?: number; q?: string; category?: string; plan?: string; veg?: string; day?: string; status?: string };
const text = (v: unknown) => ((typeof v === "string" && v) || typeof v === "number" ? String(v).slice(0, 100) : undefined);

export const Route = createFileRoute("/app/staff/kitchen/catalog/dishes")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    tab: s.tab === "categories" ? "categories" : undefined,
    page: Number(s.page) > 1 ? Math.floor(Number(s.page)) : undefined,
    q: text(s.q),
    category: text(s.category),
    plan: text(s.plan),
    veg: text(s.veg),
    day: text(s.day),
    status: text(s.status),
  }),
  loader: async () => {
    // The staff list, so a retired plan still shows by name.
    const [catalog, staff] = await Promise.all([catalogDishesFn(), catalogPlansFn()]);
    return catalog && staff && { ...catalog, plans: staff.plans };
  },
  pendingComponent: DishesLoading,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: DishesPage,
});

const DAY_OPTIONS = [{ value: "0", label: "Added in app" }, ...Array.from({ length: 14 }, (_, i) => ({ value: String(i + 1), label: `Day ${i + 1}` }))];

// Named from the fns: reading it off Route would make the route type refer to itself.
type Data = NonNullable<Awaited<ReturnType<typeof catalogDishesFn>>> & { plans: StaffPlanRow[] };

// Each tab filters on its own, so switching starts clean.
function DishesTabs() {
  return (
    <SearchTabs
      param="tab"
      reset={["page", "q", "category", "plan", "veg", "day", "status"]}
      tabs={[
        { value: "dishes", label: "Dishes" },
        { value: "categories", label: "Categories" },
      ]}
    />
  );
}

function ListHead({ q, setQ, placeholder, filters, children }: { q: string; setQ: (v: string) => void; placeholder: string; filters: ReactNode; children?: ReactNode }) {
  return (
    <Toolbar search={<SearchInput value={q} onChange={setQ} placeholder={placeholder} />} filters={filters}>
      {children}
    </Toolbar>
  );
}

// The filter's choices come with the data, so it waits disabled in its place.
function DishesLoading() {
  const { tab } = Route.useSearch();
  const [q, setQ] = useUrlFilter("q", { reset: ["page"] });
  return (
    <div className="grid gap-2">
      <DishesTabs />
      <ListHead
        q={q}
        setQ={setQ}
        placeholder={tab === "categories" ? "Search categories" : "Search dishes"}
        filters={
          <Button variant="outline" prefix={<ListFilterIcon />} disabled>
            Filter
          </Button>
        }
      />
      <ListSkeleton />
    </div>
  );
}

function DishesPage() {
  const data = Route.useLoaderData();
  const { tab } = Route.useSearch();
  if (!data) return <DeniedState />;
  return (
    <div className="grid gap-2 pb-8">
      <DishesTabs />
      {tab === "categories" ? <CategoryList data={data} /> : <DishList data={data} />}
    </div>
  );
}

function DishList({ data }: { data: Data }) {
  const search = Route.useSearch();
  const navigate = useConsoleRouter().useNavigate();
  const goTo = useNavigate();
  const [q, setQ] = useUrlFilter("q", { reset: ["page"] });
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<CatalogDishRow | null>(null);
  const needle = q.trim().toLowerCase();
  const rows = data.dishes.filter(
    (d) =>
      (!search.category || d.category === search.category) &&
      (!search.plan || d.planKeys.includes(search.plan)) &&
      (!search.veg || d.veg === (search.veg === "veg")) &&
      (!search.day || String(d.cycleDay) === search.day) &&
      (!needle || `${d.name} ${d.code}`.toLowerCase().includes(needle)),
  );
  const paged = usePaged(rows);
  const add = data.canEdit ? (
    <Button onClick={() => setCreating(true)} prefix={<PlusIcon />}>
      New dish
    </Button>
  ) : null;

  return (
    <>
      <ListHead
        q={q}
        setQ={setQ}
        placeholder="Search dishes"
        filters={
          <FilterMenu
            value={search}
            onChange={(next) => navigate({ search: next, replace: true })}
            facets={[
              { key: "category", label: "Category", options: data.options.map((c) => ({ value: c.key, label: c.label })) },
              { key: "plan", label: "Plan", options: data.plans.map((p) => ({ value: p.key, label: p.name })) },
              { key: "veg", label: "Diet", options: [{ value: "veg", label: "Vegetarian" }, { value: "nonveg", label: "Non-vegetarian" }] },
              { key: "day", label: "Cycle day", options: DAY_OPTIONS },
            ]}
          />
        }
      >
        {add}
      </ListHead>
      <Panel>
        <ResourceTable
          label="Dishes"
          rows={paged.rows}
          offset={paged.offset}
          rowKey={(d) => d.id}
          rowLabel={(d) => d.name}
          rowHref={(d) => ({ to: "/app/staff/kitchen/dishes/$code", params: { code: d.code }, search: { tier: "M", from: "dishes" } })}
          empty={data.dishes.length ? "No dish matches that search." : <EmptyState icon={UtensilsIcon} title="No dishes yet" description="Add one, or import the workbook." action={add} />}
          columns={[
            { header: "Dish", kind: "name", cell: (d) => (
              <span className="flex items-center gap-2 whitespace-normal">
                <VegMark veg={d.veg} />
                {d.name}
              </span>
            ) },
            { header: "Code", kind: "mono", secondary: true, cell: (d) => d.code },
            { header: "Category", secondary: true, cell: (d) => data.options.find((c) => c.key === d.category)?.label ?? "—" },
            { header: "Plans", secondary: true, cell: (d) => d.planKeys.map((k) => data.plans.find((p) => p.key === k)?.name ?? k).join(", ") || "—" },
            { header: "Cycle day", numeric: true, secondary: true, cell: (d) => d.cycleDay || "—" },
            { header: "Status", cell: (d) => <StatusBadge active={d.active} /> },
            ...(data.canEdit
              ? [{ header: "Actions", cell: (d: CatalogDishRow) => <RowActions noun="dish" active={d.active} onEdit={() => setEditing(d)} setActive={(active) => setActiveFn({ data: { kind: "dish", id: d.id, active } })} /> }]
              : []),
          ]}
        />
      </Panel>
      <Pager page={paged.page} hasNext={paged.hasNext} />
      {editing ? <DishDialog key={editing.id} dish={editing} categories={data.options} onClose={() => setEditing(null)} /> : null}
      {creating ? <DishDialog categories={data.options} onClose={() => setCreating(false)} onCreated={(code) => void goTo({ to: "/app/staff/kitchen/dishes/$code", params: { code }, search: { tier: "M", from: "dishes" } })} /> : null}
    </>
  );
}

function CategoryList({ data }: { data: Data }) {
  const search = Route.useSearch();
  const navigate = useConsoleRouter().useNavigate();
  const [q, setQ] = useUrlFilter("q", { reset: ["page"] });
  const [editing, setEditing] = useState<CategoryRow | null>(null);
  const needle = q.trim().toLowerCase();
  const paged = usePaged(
    data.categories.filter(
      (c) =>
        (!search.plan || c.plans.includes(search.plan)) &&
        (!search.status || c.active === (search.status === "active")) &&
        (!needle || `${c.label} ${c.key}`.toLowerCase().includes(needle)),
    ),
  );
  return (
    <>
      <ListHead
        q={q}
        setQ={setQ}
        placeholder="Search categories"
        filters={
          <FilterMenu
            value={search}
            onChange={(next) => navigate({ search: next, replace: true })}
            facets={[
              { key: "plan", label: "Plan", options: data.plans.map((p) => ({ value: p.name, label: p.name })) },
              { key: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "retired", label: "Retired" }] },
            ]}
          />
        }
      />
      <Panel>
        <ResourceTable
          label="Categories"
          rows={paged.rows}
          offset={paged.offset}
          rowKey={(c) => c.id}
          empty={data.categories.length ? "No category matches that search." : "No categories yet. Import the workbook to add them."}
          columns={[
            { header: "Category", kind: "name", cell: (c) => <span className="whitespace-normal">{c.label}</span> },
            { header: "Key", kind: "mono", secondary: true, cell: (c) => c.key },
            { header: "Plans", secondary: true, cell: (c) => <span className="block min-w-48 whitespace-normal">{c.plans.join(", ") || "—"}</span> },
            { header: "Dishes", numeric: true, secondary: true, cell: (c) => c.dishes },
            { header: "Servings per GU", numeric: true, secondary: true, cell: (c) => c.servingsPerGu },
            { header: "Status", cell: (c) => <StatusBadge active={c.active} /> },
            ...(data.canEdit
              ? [{ header: "Actions", cell: (c: CategoryRow) => <RowActions noun="category" active={c.active} onEdit={() => setEditing(c)} setActive={(active) => setActiveFn({ data: { kind: "category", id: c.id, active } })} /> }]
              : []),
          ]}
        />
      </Panel>
      <Pager page={paged.page} hasNext={paged.hasNext} />
      {editing ? <CategoryDialog key={editing.id} category={editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function CategoryDialog({ category, onClose }: { category: CategoryRow; onClose: () => void }) {
  const [label, setLabel] = useState(category.label);
  const [sortOrder, setSortOrder] = useState(String(category.sortOrder));
  return (
    <FormDialog title={`Edit ${category.label}`} run={() => updateCategoryFn({ data: { id: category.id, label, sortOrder: Number(sortOrder) } })} success="Category saved" onClose={onClose}>
      <Field id="cat-label" label="Name">
        <Input id="cat-label" required maxLength={64} value={label} onChange={(e) => setLabel(e.target.value)} />
      </Field>
      <Field id="cat-sort" label="Sort order">
        <Input id="cat-sort" type="number" inputMode="numeric" min={0} max={1000} step={1} required value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
