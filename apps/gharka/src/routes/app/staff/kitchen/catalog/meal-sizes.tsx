import { Button } from "@foundry/ui/admin/button";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Pager } from "@foundry/ui/admin/pager";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Input } from "@foundry/ui/admin/input";
import { Textarea } from "@foundry/ui/admin/textarea";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Choice, Field } from "../../../../../components/customers/forms";
import { aed } from "../../../../../components/kitchen/format";
import { FormDialog } from "../../../../../components/page/form-dialog";
import { Panel } from "@foundry/ui/admin/panel";
import { ListToolbar } from "../../../../../components/page/list-toolbar";
import { filterRows, listSearch, usePaged } from "../../../../../components/page/paging";
import { PlusIcon, TicketPercentIcon, Trash2Icon } from "lucide-react";
import { ActionButton, RowActions, StatusBadge } from "../../../../../components/page/row-actions";
import { createMealSizeFn, mealSizesFn, setActiveFn, updateMealSizeFn } from "../../../../../lib/catalog/catalog.fns";
import type { MealSizeOptions, MealSizeRow } from "../../../../../lib/catalog/service";
import { errorText } from "../../../../../lib/error-copy";

// Plan, portion and price sit in the same columns as category, meal time and GU under them.
const FORM_COLUMNS = "grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_1fr_5rem_2.25rem]";

export const Route = createFileRoute("/app/staff/kitchen/catalog/meal-sizes")({
  validateSearch: (s: Record<string, unknown>) => listSearch(s, "plan", "portion", "status"),
  loader: () => mealSizesFn(),
  pendingComponent: MealSizesLoading,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: MealSizesPage,
});

function MealSizesLoading() {
  return (
    <div className="grid gap-2">
      <ListToolbar placeholder="Search meal sizes" />
      <ListSkeleton />
    </div>
  );
}

function MealSizesPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const canDiscount = Route.useRouteContext().shell.permissions.includes("discount:update");
  const [editing, setEditing] = useState<MealSizeRow | null>(null);
  const [creating, setCreating] = useState(false);
  const paged = usePaged(
    filterRows(data?.mealSizes ?? [], search, (m) => [m.name], {
      plan: (m, v) => m.planKey === v,
      portion: (m, v) => m.tier === v,
      status: (m, v) => m.active === (v === "active"),
    }),
  );
  if (!data) return <DeniedState />;

  return (
    <div className="grid gap-2 pb-8">
      <ListToolbar
        placeholder="Search meal sizes"
        facets={[
          { key: "plan", label: "Plan", options: data.plans.map((p) => ({ value: p.key, label: p.name })) },
          { key: "portion", label: "Portion", options: [...new Map(data.mealSizes.map((m) => [m.tier, m.sizeName]))].map(([value, label]) => ({ value, label })) },
          { key: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "retired", label: "Retired" }] },
        ]}
      >
        {data.canEdit ? (
          <Button prefix={<PlusIcon />} onClick={() => setCreating(true)}>
            New meal size
          </Button>
        ) : null}
      </ListToolbar>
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
            { header: "Plan", cell: (m) => `${m.planName} · ${m.sizeName}` },
            { header: "GU per meal", secondary: true, cell: (m) => <span className="block min-w-48 whitespace-normal">{m.items.map((i) => `${i.label} ${i.gu}`).join(" · ")}</span> },
            { header: "kcal a day", numeric: true, secondary: true, cell: (m) => `${m.kcalMin} to ${m.kcalMax}` },
            { header: "Base price", numeric: true, secondary: true, cell: (m) => aed(m.priceAed) },
            { header: "Status", cell: (m) => <StatusBadge active={m.active} /> },
            ...(data.canEdit
              ? [{ header: "Actions", numeric: true, cell: (m: MealSizeRow) => (
                  <span className="flex items-center justify-end gap-1">
                    {canDiscount ? (
                      <ActionButton tip="Add discount" aria-label={`Add discount for ${m.name}`} render={<ConsoleLink to="/app/staff/kitchen/catalog/discounts" search={{ add: "meal_size", target: m.id }} />}>
                        <TicketPercentIcon />
                      </ActionButton>
                    ) : null}
                    <RowActions noun="meal size" active={m.active} onEdit={() => setEditing(m)} setActive={(active) => setActiveFn({ data: { kind: "meal_size", id: m.id, active } })} />
                  </span>
                ) }]
              : []),
          ]}
        />
      </Panel>
      <Pager page={paged.page} pages={paged.pages} />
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
  const [tier, setTier] = useState(size?.tier ?? "");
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
  const sizesOf = (id: string) => options.plans.find((p) => p.id === id)?.sizes ?? [];
  const unused = linked.filter((c) => !items.some((i) => i.category === c.key));
  const set = (key: number, patch: Partial<(typeof items)[number]>) => setItems((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const pickPlan = (id: string) => {
    setPlanId(id);
    if (!sizesOf(id).some((s) => s.key === tier)) setTier("");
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
      <div className={FORM_COLUMNS}>
        <Field id="ms-plan" label="Plan">
          <Choice id="ms-plan" value={planId} placeholder="Plan" onChange={pickPlan} options={options.plans.filter((p) => p.active || p.id === size?.planId).map((p) => ({ value: p.id, label: p.name }))} />
        </Field>
        <Field id="ms-portion" label="Portion">
          <Choice id="ms-portion" value={tier} placeholder="Portion" disabled={!planId} onChange={setTier} options={sizesOf(planId).map((s) => ({ value: s.key, label: s.name }))} />
        </Field>
        <div className="col-span-2">
          <Field id="ms-price" label="Price, AED a day">
            <Input id="ms-price" type="number" inputMode="decimal" step="0.01" min="0.01" max={10000} required value={price} onChange={(e) => setPrice(e.target.value)} />
          </Field>
        </div>
      </div>
      <div className="grid gap-3">
        <p className="text-xs text-muted-foreground">
          GU (Gharka unit) is how much of an item the meal has: 1 GU is one snack-sized portion. It sets the cooked grams and calories, not the price.
        </p>
        {items.map((i, n) => (
          <div key={i.key} role="group" aria-label={`Item ${n + 1}`} className={FORM_COLUMNS}>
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
            <ActionButton type="button" tip="Remove item" className="justify-self-end" aria-label={`Remove item ${n + 1}`} disabled={items.length === 1} onClick={() => setItems(items.filter((r) => r.key !== i.key))}>
              <Trash2Icon />
            </ActionButton>
            {(() => {
              const category = options.categories.find((c) => c.key === i.category);
              if (!category || !(Number(i.gu) > 0)) return null;
              const servings = Math.round(Number(i.gu) * category.servingsPerGu * 100) / 100;
              return <p className="col-span-full text-xs text-muted-foreground">{`${i.gu} GU of ${category.label} = ${servings} ${servings === 1 ? "serving" : "servings"}`}</p>;
            })()}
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
