import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Pager } from "@foundry/ui/admin/pager";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { SearchTabs } from "@foundry/ui/admin/search-tabs";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { Tooltip } from "@foundry/ui/admin/tooltip";
import { ConfirmDialog } from "@foundry/ui/admin/confirm-dialog";
import { Input } from "@foundry/ui/admin/input";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { ExternalLinkIcon, PlusIcon, UtensilsIcon } from "lucide-react";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { useState } from "react";
import { round2, servingsText } from "../../../../../components/kitchen/meal-size-form";
import { Choice, Field } from "../../../../../components/customers/forms";
import { DishDialog } from "../../../../../components/kitchen/dish-dialog";
import { VegMark } from "../../../../../components/kitchen/format";
import { EmptyState } from "../../../../../components/page/empty-state";
import { FormDialog } from "../../../../../components/page/form-dialog";
import { HowItWorks } from "../../../../../components/page/how-it-works";
import { Panel } from "@foundry/ui/admin/panel";
import { ListToolbar } from "../../../../../components/page/list-toolbar";
import { filterRows, listSearch, usePaged } from "../../../../../components/page/paging";
import { ActionButton, RowActions, StatusBadge } from "../../../../../components/page/row-actions";
import { catalogDishesFn, catalogPlansFn, createCategoryFn, setActiveFn, updateCategoryFn } from "../../../../../lib/catalog/catalog.fns";
import { createMealTimeFn } from "../../../../../lib/meal-times/meal-times.fns";
import type { CatalogDishRow, CategoryRow, StaffPlanRow } from "../../../../../lib/catalog/service";
import { errorText } from "../../../../../lib/error-copy";
import { nextCycleDate } from "../../../../../lib/kitchen/cycle";
import { kcalRangeText } from "../../../../../lib/kitchen/nutrition";
import { fromIso } from "../../../../../lib/plan-builder";

export const Route = createFileRoute("/app/staff/kitchen/catalog/dishes")({
  validateSearch: (s: Record<string, unknown>) => ({
    ...listSearch(s, "category", "plan", "veg", "day", "status", "recipes", "sort"),
    tab: s.tab === "categories" ? ("categories" as const) : undefined,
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

const SORT_OPTIONS = [{ value: "kcal", label: "Calories, low to high" }, { value: "kcal-desc", label: "Calories, high to low" }];

/** Sorted by the middle of the calorie range. A dish on no plan sorts last either way; an offered dish with no recipe counts as lowest, so a broken one comes first. */
const kcalKey = (d: CatalogDishRow) => (d.kcalRange ? (d.kcalRange[0] + d.kcalRange[1]) / 2 : d.planKeys.length ? -1 : null);

function sortByKcal(rows: CatalogDishRow[], sort: string | undefined) {
  if (sort !== "kcal" && sort !== "kcal-desc") return rows;
  const dir = sort === "kcal" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const [x, y] = [kcalKey(a), kcalKey(b)];
    return x === null || y === null ? Number(x === null) - Number(y === null) : (x - y) * dir;
  });
}

const nextDay = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const startDay = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function CycleDayCell({ dish, cycle }: { dish: CatalogDishRow; cycle: Data["cycle"] }) {
  const next = nextCycleDate(dish.cycleDay, cycle.today, cycle.start, cycle.days);
  if (!next) return <>—</>;
  return (
    <span className="grid">
      Day {dish.cycleDay}
      <span className="text-xs font-normal text-muted-foreground">{nextDay.format(fromIso(next))}</span>
    </span>
  );
}

const needsAttention = (d: CatalogDishRow) => d.missing.length > 0 || d.short.length > 0;

const MAX_BADGES = 3;

function OfferedCell({ dish, name }: { dish: CatalogDishRow; name: (key: string) => string }) {
  if (!dish.planKeys.length) return <span className="text-muted-foreground">None</span>;
  const rest = dish.planKeys.length - MAX_BADGES;
  return (
    <span className="flex min-w-32 flex-wrap items-center gap-1 whitespace-normal">
      {dish.planKeys.slice(0, MAX_BADGES).map((k) => (
        <Badge key={k} variant="gray" contrast="low">
          {name(k)}
        </Badge>
      ))}
      {rest > 0 ? <span className="text-xs text-muted-foreground">+{rest}</span> : null}
    </span>
  );
}

function KcalCell({ dish, name }: { dish: CatalogDishRow; name: (key: string) => string }) {
  if (!dish.planKeys.length) return <span className="text-muted-foreground">-</span>;
  if (!dish.kcalRange) return <span className="font-medium text-warning">No recipe</span>;
  const perPlan = dish.planKeys.map((k) => `${name(k)}: ${dish.recipes[k] ? `${dish.recipes[k].kcal} kcal` : "no recipe"}`).join(", ");
  return (
    <Tooltip text={perPlan}>
      <span tabIndex={0} className="rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {kcalRangeText(dish.kcalRange)}
        <span className="sr-only"> ({perPlan})</span>
      </span>
    </Tooltip>
  );
}

function RecipesCell({ dish, name }: { dish: CatalogDishRow; name: (key: string) => string }) {
  if (!dish.planKeys.length) return <span className="text-muted-foreground">-</span>;
  if (!needsAttention(dish)) return <span className="text-xs text-ok">{dish.planKeys.length === 1 ? "Ready" : `All ${dish.planKeys.length} ready`}</span>;
  const some = (keys: string[]) => keys.slice(0, 2).map(name).join(", ") + (keys.length > 2 ? ` +${keys.length - 2}` : "");
  return (
    <span className="grid min-w-32 gap-0.5 whitespace-normal font-medium text-warning">
      {dish.missing.length ? <span>Missing: {some(dish.missing)}</span> : null}
      {dish.short.length ? <span>Short: {some(dish.short)}</span> : null}
    </span>
  );
}

// Named from the fns: reading it off Route would make the route type refer to itself.
type Data = NonNullable<Awaited<ReturnType<typeof catalogDishesFn>>> & { plans: StaffPlanRow[] };

// Each tab filters on its own, so switching starts clean.
function DishesTabs() {
  return (
    <SearchTabs
      param="tab"
      reset={["page", "q", "category", "plan", "veg", "day", "status", "recipes", "sort"]}
      tabs={[
        { value: "dishes", label: "Dishes" },
        { value: "categories", label: "Categories" },
      ]}
    />
  );
}

function DishesLoading() {
  const { tab } = Route.useSearch();
  return (
    <div className="grid gap-2">
      <DishesTabs />
      <ListToolbar placeholder={tab === "categories" ? "Search categories" : "Search dishes"} />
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
  const goTo = useNavigate();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<CatalogDishRow | null>(null);
  const name = (key: string) => data.plans.find((p) => p.key === key)?.name ?? key;
  const paged = usePaged(
    sortByKcal(
      filterRows(data.dishes, search, (d) => [`${d.name} ${d.code}`], {
        category: (d, v) => d.category === v,
        plan: (d, v) => d.planKeys.includes(v),
        veg: (d, v) => d.veg === (v === "veg"),
        day: (d, v) => String(d.cycleDay) === v,
        status: (d, v) => d.active === (v === "active"),
        recipes: (d, v) => (v === "ready" ? d.planKeys.length > 0 && !needsAttention(d) : needsAttention(d)),
      }),
      search.sort,
    ),
  );
  const add = data.canEdit ? (
    <Button onClick={() => setCreating(true)} prefix={<PlusIcon />}>
      New dish
    </Button>
  ) : null;

  return (
    <>
      <HowItWorks>
        <ul>
          <li>
            Each dish has a cycle day, from 1 to {data.cycle.days}. The menu repeats every {data.cycle.days} days, counted from {startDay.format(fromIso(data.cycle.start))}, so a dish is on the menu on every date with its cycle day. Change the start date or length in Settings &gt; Kitchen. The Cycle day column shows the next date each dish comes up.
          </li>
          <li>Fill week in Weekly menus builds a draft week from these dishes, for the days you deliver. You can change it before you release it.</li>
          <li>A dish added here has no cycle day, so Fill week skips it. Add it to a week by hand.</li>
          <li>Each plan has its own recipe for a dish. Its calories come from the ingredients in that recipe.</li>
        </ul>
      </HowItWorks>
      <ListToolbar
        placeholder="Search dishes"
        facets={[
          { key: "category", label: "Category", options: data.options.map((c) => ({ value: c.key, label: c.label })) },
          { key: "plan", label: "Plan", options: data.plans.map((p) => ({ value: p.key, label: p.name })) },
          { key: "veg", label: "Diet", options: [{ value: "veg", label: "Vegetarian" }, { value: "nonveg", label: "Non-vegetarian" }] },
          { key: "day", label: "Cycle day", options: DAY_OPTIONS },
          { key: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "retired", label: "Retired" }] },
          { key: "recipes", label: "Recipes", options: [{ value: "ready", label: "All ready" }, { value: "attention", label: "Needs attention" }] },
          { key: "sort", label: "Sort", options: SORT_OPTIONS },
        ]}
      >
        {add}
      </ListToolbar>
      <Panel>
        <ResourceTable
          label="Dishes"
          rows={paged.rows}
          offset={paged.offset}
          rowKey={(d) => d.id}
          rowLabel={(d) => d.name}
          rowHref={(d) => ({ to: "/app/staff/kitchen/dishes/$code", params: { code: d.code }, search: { from: "dishes" } })}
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
            { header: "Cycle day", numeric: true, secondary: true, cell: (d) => <CycleDayCell dish={d} cycle={data.cycle} /> },
            { header: "Offered to", cell: (d) => <OfferedCell dish={d} name={name} /> },
            { header: "Calories", numeric: true, cell: (d) => <KcalCell dish={d} name={name} /> },
            { header: "Recipes", cell: (d) => <RecipesCell dish={d} name={name} /> },
            { header: "Status", cell: (d) => <StatusBadge active={d.active} /> },
            ...(data.canEdit
              ? [{ header: "Actions", numeric: true, cell: (d: CatalogDishRow) => (
                  <span className="flex items-center justify-end gap-1">
                    <ActionButton tip="Open dish and recipes" aria-label={`Open ${d.name}`} render={<ConsoleLink to={`/app/staff/kitchen/dishes/${d.code}`} search={{ from: "dishes" }} />}>
                      <ExternalLinkIcon />
                    </ActionButton>
                    <RowActions noun="dish" active={d.active} onEdit={() => setEditing(d)} setActive={(active) => setActiveFn({ data: { kind: "dish", id: d.id, active } })} />
                  </span>
                ) }]
              : []),
          ]}
        />
      </Panel>
      <Pager page={paged.page} pages={paged.pages} />
      {editing ? <DishDialog key={editing.id} dish={editing} categories={data.options} onClose={() => setEditing(null)} /> : null}
      {creating ? <DishDialog categories={data.options} onClose={() => setCreating(false)} onCreated={(code) => void goTo({ to: "/app/staff/kitchen/dishes/$code", params: { code }, search: { from: "dishes" } })} /> : null}
    </>
  );
}

function CategoryList({ data }: { data: Data }) {
  const search = Route.useSearch();
  const [editing, setEditing] = useState<CategoryRow | "new" | null>(null);
  const times = (c: CategoryRow) => data.mealTimes.filter((t) => c.mealTimeIds.includes(t.id)).map((t) => t.label).join(", ") || "Not set";
  const paged = usePaged(
    filterRows(data.categories, search, (c) => [`${c.label} ${c.key}`], {
      plan: (c, v) => c.plans.includes(v),
      status: (c, v) => c.active === (v === "active"),
    }),
  );
  return (
    <>
      <HowItWorks>
        <p>Meal sizes are counted in GU. For each category, set how many servings 1 GU is.</p>
        <p>Every meal size uses it, so changing a conversion changes the cooked grams and calories of each meal size that uses that category. A plan picks which categories it uses.</p>
      </HowItWorks>
      <ListToolbar
        placeholder="Search categories"
        facets={[
          { key: "plan", label: "Plan", options: data.plans.map((p) => ({ value: p.name, label: p.name })) },
          { key: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "retired", label: "Retired" }] },
        ]}
      >
        {data.canEdit ? (
          <Button onClick={() => setEditing("new")} prefix={<PlusIcon />}>
            New category
          </Button>
        ) : null}
      </ListToolbar>
      <Panel>
        <ResourceTable
          label="Categories"
          rows={paged.rows}
          offset={paged.offset}
          rowKey={(c) => c.id}
          empty={data.categories.length ? "No category matches that search." : "No categories yet."}
          columns={[
            { header: "Category", kind: "name", cell: (c) => <span className="whitespace-normal">{c.label}</span> },
            { header: "Key", kind: "mono", secondary: true, cell: (c) => c.key },
            { header: "Plans", secondary: true, cell: (c) => <span className="block min-w-48 whitespace-normal">{c.plans.join(", ") || "—"}</span> },
            { header: "Delivered at", secondary: true, cell: (c) => <span className="block min-w-32 whitespace-normal">{times(c)}</span> },
            { header: "Dishes", numeric: true, secondary: true, cell: (c) => c.dishes },
            { header: "Conversion", cell: (c) => (data.canEdit ? <Conversion key={`${c.id}-${c.servingsPerGu}`} category={c} /> : `1 GU = ${servingsText(c.servingsPerGu)}`) },
            { header: "Status", cell: (c) => <StatusBadge active={c.active} /> },
            ...(data.canEdit
              ? [{ header: "Actions", numeric: true, cell: (c: CategoryRow) => <RowActions noun="category" active={c.active} onEdit={() => setEditing(c)} setActive={(active) => setActiveFn({ data: { kind: "category", id: c.id, active } })} /> }]
              : []),
          ]}
        />
      </Panel>
      <Pager page={paged.page} pages={paged.pages} />
      {editing ? <CategoryDialog key={editing === "new" ? "new" : editing.id} category={editing === "new" ? null : editing} data={data} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

/** "1 GU = [N] servings", saved on leaving the field once confirmed. */
function Conversion({ category }: { category: CategoryRow }) {
  const router = useRouter();
  const [value, setValue] = useState(String(category.servingsPerGu));
  const [next, setNext] = useState<number | null>(null);
  const reset = () => setValue(String(category.servingsPerGu));
  const ask = () => {
    const n = round2(Number(value));
    if (n >= 0.01 && n <= 100 && n !== category.servingsPerGu) setNext(n);
    else reset();
  };
  return (
    <span className="flex items-center gap-2 whitespace-nowrap">
      1 GU =
      <Input aria-label={`Servings in 1 GU of ${category.label}`} type="number" inputMode="decimal" step="0.01" min="0.01" max={100} className="w-20 text-center" value={value}
        onChange={(e) => setValue(e.target.value)} onBlur={ask} onKeyDown={(e) => e.key === "Enter" && ask()} />
      {Number(value) === 1 ? "serving" : "servings"}
      <ConfirmDialog
        open={next !== null}
        onOpenChange={(open) => {
          if (open) return;
          setNext(null);
          reset();
        }}
        destructive={false}
        title={`Change 1 GU of ${category.label} to ${servingsText(next ?? 0)}?`}
        description="This changes the cooked grams and calories of every meal size that uses this category."
        confirmLabel="Change conversion"
        onConfirm={async () => {
          const res = await updateCategoryFn({ data: { id: category.id, label: category.label, sortOrder: category.sortOrder, servingsPerGu: next! } });
          if (!res.ok) throw new Error(errorText(new Error(res.code)));
          await router.invalidate();
        }}
      />
    </span>
  );
}

function Ticks({ id, label, options, value, onChange }: { id: string; label: string; options: { id: string; label: string }[]; value: string[]; onChange: (ids: string[]) => void }) {
  return (
    <div role="group" aria-labelledby={id} className="grid gap-2">
      <span id={id} className="text-sm font-medium">{label}</span>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = value.includes(o.id);
          return (
            <Button key={o.id} type="button" variant={on ? "default" : "outline"} aria-pressed={on} onClick={() => onChange(on ? value.filter((v) => v !== o.id) : [...value, o.id])}>
              {`${on ? "✓" : "+"} ${o.label}`}
            </Button>
          );
        })}
      </div>
    </div>
  );
}

/** `category` null makes a new one. */
function CategoryDialog({ category, data, onClose }: { category: CategoryRow | null; data: Data; onClose: () => void }) {
  const router = useRouter();
  const [label, setLabel] = useState(category?.label ?? "");
  const [sortOrder, setSortOrder] = useState(String(category?.sortOrder ?? 0));
  const [servings, setServings] = useState("1");
  const [mealTimeIds, setMealTimeIds] = useState(category?.mealTimeIds ?? []);
  const [planIds, setPlanIds] = useState(category?.planIds ?? []);
  const [newTime, setNewTime] = useState("");
  const [main, setMain] = useState(true);
  const [adding, setAdding] = useState(false);
  const [timeError, setTimeError] = useState("");
  const times = data.mealTimes.filter((t) => t.active || mealTimeIds.includes(t.id));
  const addTime = async () => {
    const name = newTime.trim();
    if (!name || adding) return;
    setAdding(true);
    setTimeError("");
    try {
      const res = await createMealTimeFn({ data: { label: name, icon: null, sortOrder: data.mealTimes.length, active: true, main } });
      if (!res.ok) return setTimeError("Could not add that meal time. A kitchen can have 8 at most.");
      await router.invalidate();
      setMealTimeIds((ids) => [...ids, res.id]);
      setNewTime("");
    } catch (e) {
      setTimeError(errorText(e as Error));
    } finally {
      setAdding(false);
    }
  };
  return (
    <FormDialog
      title={category ? `Edit ${category.label}` : "New category"}
      label={category ? "Save" : "Add category"}
      run={async () => {
        if (!mealTimeIds.length) return { ok: false as const, code: "invalid", message: "Choose when this category is delivered." };
        return category
          ? updateCategoryFn({ data: { id: category.id, label, sortOrder: Number(sortOrder), mealTimeIds, planIds } })
          : createCategoryFn({ data: { label, servingsPerGu: Number(servings), mealTimeIds, planIds } });
      }}
      success={category ? "Category saved" : "Category added"}
      onClose={onClose}
    >
      <Field id="cat-label" label="Name">
        <Input id="cat-label" required maxLength={64} value={label} onChange={(e) => setLabel(e.target.value)} />
      </Field>
      <Ticks id="cat-time" label="Delivered at" options={times.map((t) => ({ id: t.id, label: t.label }))} value={mealTimeIds} onChange={setMealTimeIds} />
      {mealTimeIds.length > 1 ? <p className="text-xs text-muted-foreground">Each time gets its own dish on the weekly menu, and counts as a meal of its own.</p> : null}
      <Field id="cat-new-time" label="New meal time">
        <div className="flex gap-2">
          <Input id="cat-new-time" maxLength={64} placeholder="e.g. Iftar" value={newTime} onChange={(e) => setNewTime(e.target.value)} onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            void addTime();
          }} />
          <Button type="button" variant="outline" disabled={!newTime.trim() || adding} onClick={() => void addTime()} prefix={<PlusIcon />}>Add time</Button>
        </div>
      </Field>
      <label className="-mt-2 flex items-center gap-2 text-sm">
        <Checkbox checked={main} onCheckedChange={(v) => setMain(v === true)} />
        The new time is a main meal (like lunch or dinner, not a snack)
      </label>
      {timeError ? <p role="alert" className="text-xs text-destructive">{timeError}</p> : null}
      <Ticks id="cat-plans" label="Plans that use it" options={data.plans.filter((p) => p.active || planIds.includes(p.id)).map((p) => ({ id: p.id, label: p.name }))} value={planIds} onChange={setPlanIds} />
      {category ? (
        <Field id="cat-sort" label="Sort order">
          <Input id="cat-sort" type="number" inputMode="numeric" min={0} max={1000} step={1} required value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
        </Field>
      ) : (
        <Field id="cat-servings" label="Servings in 1 GU">
          <Input id="cat-servings" type="number" inputMode="decimal" min={0.01} max={100} step={0.01} required value={servings} onChange={(e) => setServings(e.target.value)} />
        </Field>
      )}
    </FormDialog>
  );
}
