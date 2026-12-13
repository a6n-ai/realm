import { Button } from "@foundry/ui/admin/button";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Pager } from "@foundry/ui/admin/pager";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { SearchInput, Toolbar } from "@foundry/ui/admin/toolbar";
import { useUrlFilter } from "@foundry/ui/admin/use-url-filter";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Input } from "@foundry/ui/admin/input";
import { FilterMenu } from "@foundry/ui/admin/filter-menu";
import { useConsoleRouter } from "@foundry/ui/admin/router";
import { Textarea } from "@foundry/ui/admin/textarea";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { Choice, Field } from "../../../../../components/customers/forms";
import { aed } from "../../../../../components/kitchen/format";
import { FormDialog } from "../../../../../components/page/form-dialog";
import { Panel } from "@foundry/ui/admin/panel";
import { usePaged } from "../../../../../components/page/paging";
import { ListFilterIcon, PlusIcon, TicketPercentIcon, Trash2Icon } from "lucide-react";
import { RowActions, StatusBadge } from "../../../../../components/page/row-actions";
import { createMealSizeFn, mealSizesFn, setActiveFn, updateMealSizeFn } from "../../../../../lib/catalog/catalog.fns";
import type { MealSizeOptions, MealSizeRow } from "../../../../../lib/catalog/service";
import { errorText } from "../../../../../lib/error-copy";
import { PORTION_OF, PORTIONS } from "../../../../../lib/plan-builder";

type Search = { page?: number; q?: string; plan?: string; portion?: string; status?: string };
const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const portionLabel = (tier: MealSizeRow["tier"]) => PORTIONS.find((p) => p.id === PORTION_OF[tier])!.label;

export const Route = createFileRoute("/app/staff/kitchen/catalog/meal-sizes")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    page: Number(s.page) > 1 ? Math.floor(Number(s.page)) : undefined,
    q: text(s.q),
    plan: text(s.plan),
    portion: text(s.portion),
    status: text(s.status),
  }),
  loader: () => mealSizesFn(),
  pendingComponent: MealSizesLoading,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: MealSizesPage,
});

function MealSizesHead({ q, setQ, filters, children }: { q: string; setQ: (v: string) => void; filters: ReactNode; children?: ReactNode }) {
  return (
    <Toolbar search={<SearchInput value={q} onChange={setQ} placeholder="Search meal sizes" />} filters={filters}>
      {children}
    </Toolbar>
  );
}

// The filter's choices come with the data, so it waits disabled in its place.
function MealSizesLoading() {
  const [q, setQ] = useUrlFilter("q", { reset: ["page"] });
  return (
    <div className="grid gap-2">
      <MealSizesHead q={q} setQ={setQ} filters={<Button variant="outline" prefix={<ListFilterIcon />} disabled>Filter</Button>} />
      <ListSkeleton />
    </div>
  );
}

function MealSizesPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = useConsoleRouter().useNavigate();
  const canDiscount = Route.useRouteContext().shell.permissions.includes("discount:update");
  const [q, setQ] = useUrlFilter("q", { reset: ["page"] });
  const [editing, setEditing] = useState<MealSizeRow | null>(null);
  const [creating, setCreating] = useState(false);
  const needle = q.trim().toLowerCase();
  const paged = usePaged(
    (data?.mealSizes ?? []).filter(
      (m) =>
        (!needle || m.name.toLowerCase().includes(needle)) &&
        (!search.plan || m.planKey === search.plan) &&
        (!search.portion || m.tier === search.portion) &&
        (!search.status || m.active === (search.status === "active")),
    ),
  );
  if (!data) return <DeniedState />;

  return (
    <div className="grid gap-2 pb-8">
      <MealSizesHead
        q={q}
        setQ={setQ}
        filters={
          <FilterMenu
            value={search}
            onChange={(next) => navigate({ search: next, replace: true })}
            facets={[
              { key: "plan", label: "Plan", options: data.plans.map((p) => ({ value: p.key, label: p.name })) },
              { key: "portion", label: "Portion", options: (["S", "M", "L"] as const).map((t) => ({ value: t, label: portionLabel(t) })) },
              { key: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "retired", label: "Retired" }] },
            ]}
          />
        }
      >
        {data.canEdit ? (
          <Button prefix={<PlusIcon />} onClick={() => setCreating(true)}>
            New meal size
          </Button>
        ) : null}
      </MealSizesHead>
      <Panel>
        <ResourceTable
          label="Meal sizes"
          rows={paged.rows}
          offset={paged.offset}
          rowKey={(m) => m.id}
          empty={data.mealSizes.length ? "No meal size matches that search." : "No meal sizes yet. Add one, or import the workbook."}
          columns={[
            { header: "Meal size", kind: "name", cell: (m) => (
              <span className="grid whitespace-normal">
                {m.name}
                {m.description ? <span className="text-xs font-normal text-muted-foreground">{m.description}</span> : null}
              </span>
            ) },
            { header: "Plan", cell: (m) => `${m.planName} · ${portionLabel(m.tier)}` },
            { header: "GU per meal", secondary: true, cell: (m) => <span className="block min-w-48 whitespace-normal">{m.items.map((i) => `${i.label} ${i.gu}`).join(" · ")}</span> },
            { header: "kcal a day", numeric: true, secondary: true, cell: (m) => `${m.kcalMin} to ${m.kcalMax}` },
            { header: "Base price", numeric: true, secondary: true, cell: (m) => aed(m.priceAed) },
            { header: "Status", cell: (m) => <StatusBadge active={m.active} /> },
            ...(data.canEdit
              ? [{ header: "Actions", cell: (m: MealSizeRow) => (
                  <span className="flex items-center justify-end gap-1">
                    {canDiscount ? (
                      <Button variant="ghost" size="icon" aria-label={`Add discount for ${m.name}`} title="Add discount" render={<ConsoleLink to="/app/staff/discounts" search={{ add: "meal_size", target: m.id }} />}>
                        <TicketPercentIcon />
                      </Button>
                    ) : null}
                    <RowActions noun="meal size" active={m.active} onEdit={() => setEditing(m)} setActive={(active) => setActiveFn({ data: { kind: "meal_size", id: m.id, active } })} />
                  </span>
                ) }]
              : []),
          ]}
        />
      </Panel>
      <Pager page={paged.page} hasNext={paged.hasNext} />
      {creating ? <MealSizeDialog size={null} options={data} onClose={() => setCreating(false)} /> : null}
      {editing ? <MealSizeDialog key={editing.id} size={editing} options={data} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

/** `size` null makes a new one. */
function MealSizeDialog({ size, options, onClose }: { size: MealSizeRow | null; options: MealSizeOptions; onClose: () => void }) {
  const [name, setName] = useState(size?.name ?? "");
  const [description, setDescription] = useState(size?.description ?? "");
  const [planId, setPlanId] = useState(size?.planId ?? "");
  const [tier, setTier] = useState<MealSizeRow["tier"] | "">(size?.tier ?? "");
  const [price, setPrice] = useState(size ? String(size.priceAed) : "");
  const [active, setActive] = useState(size?.active ?? true);
  const [items, setItems] = useState(() =>
    size ? size.items.map((i, key) => ({ key, category: i.category, mealTimeId: i.mealTimeId, gu: String(i.gu) })) : [{ key: 0, category: "", mealTimeId: "", gu: "" }],
  );
  const categoriesOf = (id: string) => {
    const planKey = options.plans.find((p) => p.id === id)?.key;
    return options.categories.filter((c) => c.planKeys.includes(planKey ?? ""));
  };
  const linked = categoriesOf(planId);
  const unused = linked.filter((c) => !items.some((i) => i.category === c.key));
  const set = (key: number, patch: Partial<(typeof items)[number]>) => setItems((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const pickPlan = (id: string) => {
    setPlanId(id);
    const keys = categoriesOf(id).map((c) => c.key);
    setItems((rows) => rows.map((r) => (keys.includes(r.category) ? r : { ...r, category: "" })));
  };
  const save = async () => {
    const refused = { ok: false as const, code: "invalid", message: "Pick a plan and portion, and give every item its own category from that plan and a meal time." };
    if (!planId || !tier || items.some((i) => !i.category || !i.mealTimeId)) return refused;
    const data = { name, description, planId, tier, priceAed: Number(price), active, items: items.map(({ category, mealTimeId, gu }) => ({ category, mealTimeId, gu: Number(gu) })) };
    const res = size ? await updateMealSizeFn({ data: { id: size.id, ...data } }) : await createMealSizeFn({ data });
    return !res.ok && res.code === "invalid" ? refused : res;
  };
  return (
    <FormDialog
      title={size ? `Edit ${size.name}` : "New meal size"}
      description={
        size
          ? `As saved, a day with every meal time costs ${aed(size.fullDayAed)} after each time's price multiplier. Changing the items also changes the portions and calories shown, including on the public menu.`
          : "One meal size can be on sale for each plan and portion."
      }
      run={save}
      success={size ? "Meal size saved" : "Meal size added"}
      onClose={onClose}
    >
      {size ? (
        <Field id="ms-key" label="Key">
          <Input id="ms-key" value={size.key} disabled />
        </Field>
      ) : null}
      <Field id="ms-name" label="Name">
        <Input id="ms-name" required maxLength={128} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field id="ms-description" label="Description">
        <Textarea id="ms-description" maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="ms-plan" label="Plan">
          <Choice id="ms-plan" value={planId} placeholder="Plan" onChange={pickPlan} options={options.plans.filter((p) => p.active || p.id === size?.planId).map((p) => ({ value: p.id, label: p.name }))} />
        </Field>
        <Field id="ms-portion" label="Portion">
          <Choice id="ms-portion" value={tier} placeholder="Portion" onChange={setTier} options={(["S", "M", "L"] as const).map((t) => ({ value: t, label: portionLabel(t) }))} />
        </Field>
        <Field id="ms-price" label="Price, AED a day">
          <Input id="ms-price" type="number" inputMode="decimal" step="0.01" min="0.01" max={10000} required value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
      </div>
      <div className="grid gap-3">
        {items.map((i, n) => (
          <div key={i.key} role="group" aria-label={`Item ${n + 1}`} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_1fr_5rem_auto]">
            <Field id={`ms-category-${i.key}`} label="Category">
              <Choice id={`ms-category-${i.key}`} value={i.category} placeholder="Category" onChange={(category) => set(i.key, { category })}
                options={linked.filter((c) => c.key === i.category || unused.includes(c)).map((c) => ({ value: c.key, label: c.label }))} />
            </Field>
            <Field id={`ms-time-${i.key}`} label="Meal time">
              <Choice id={`ms-time-${i.key}`} value={i.mealTimeId} placeholder="Meal time" onChange={(mealTimeId) => set(i.key, { mealTimeId })}
                options={options.mealTimes.map((t) => ({ value: t.id, label: t.label }))} />
            </Field>
            <Field id={`ms-gu-${i.key}`} label="GU">
              <Input id={`ms-gu-${i.key}`} type="number" inputMode="decimal" step="0.01" min="0.01" max={100} required value={i.gu} onChange={(e) => set(i.key, { gu: e.target.value })} />
            </Field>
            <Button type="button" variant="ghost" size="icon" className="justify-self-end" aria-label={`Remove item ${n + 1}`} title="Remove item" disabled={items.length === 1} onClick={() => setItems(items.filter((r) => r.key !== i.key))}>
              <Trash2Icon />
            </Button>
          </div>
        ))}
        <Button type="button" variant="outline" className="justify-self-start" prefix={<PlusIcon />} disabled={!unused.length || items.length >= 20}
          onClick={() => setItems([...items, { key: Math.max(-1, ...items.map((i) => i.key)) + 1, category: "", mealTimeId: "", gu: "" }])}>
          Add item
        </Button>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={active} onCheckedChange={(v) => setActive(v === true)} />
        Active
      </label>
    </FormDialog>
  );
}
