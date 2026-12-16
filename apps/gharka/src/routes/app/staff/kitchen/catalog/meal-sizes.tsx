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
import { addInOrder, conversionText, round2, servingsText, stepBy } from "../../../../../components/kitchen/meal-size-form";
import { FormDialog } from "../../../../../components/page/form-dialog";
import { Panel } from "@foundry/ui/admin/panel";
import { HowItWorks } from "../../../../../components/page/how-it-works";
import { ListToolbar } from "../../../../../components/page/list-toolbar";
import { filterRows, listSearch, usePaged } from "../../../../../components/page/paging";
import { ChevronDownIcon, ChevronUpIcon, MinusIcon, PlusIcon, TicketPercentIcon, Trash2Icon } from "lucide-react";
import { ActionButton, RowActions, StatusBadge } from "../../../../../components/page/row-actions";
import { createMealSizeFn, mealSizesFn, setActiveFn, updateMealSizeFn } from "../../../../../lib/catalog/catalog.fns";
import type { MealSizeOptions, MealSizeRow } from "../../../../../lib/catalog/service";
import { errorText } from "../../../../../lib/error-copy";
import { calorieRange, kcalRangeText } from "../../../../../lib/kitchen/nutrition";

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
      <HowItWorks>
        <ul>
          <li>A meal size is what a customer starts with: one portion size of one plan. A plan has one meal size for each portion size it offers.</li>
          <li>It lists the meals of a day and how many GU of each category go in each meal. How many servings a GU is comes from the category.</li>
          <li>Price per day is the price when the customer takes every meal. A customer who picks fewer meals pays for the meals they pick.</li>
          <li>Calories a day are the servings times the lightest to the heaviest dish of that plan for each meal. The dish calories come from the recipes under Dishes &amp; Categories.</li>
        </ul>
      </HowItWorks>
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
                <span className="text-xs font-normal text-muted-foreground">{[m.planName, m.sizeName].filter(Boolean).join(" · ")}</span>
              </span>
            ) },
            { header: "Meals", secondary: true, cell: (m) => <span className="block min-w-40 whitespace-normal">{m.items.map((i) => i.label).join(", ")}</span> },
            { header: "Servings a day", numeric: true, secondary: true, cell: (m) => servingsText(m.servings) },
            { header: "Calories a day", numeric: true, secondary: true, cell: (m) => <DayCalories size={m} /> },
            { header: "Price per day", numeric: true, cell: (m) => aed(m.priceAed) },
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

/** The calories a day of one size gives, worked out from its recipes. */
function DayCalories({ size }: { size: MealSizeRow }) {
  return <span className="whitespace-normal">{size.kcalMax ? kcalRangeText([size.kcalMin, size.kcalMax]) : "No recipes yet"}</span>;
}

/** A -/+ control whose value can still be typed. */
function Stepper({ id, label, unit, lead, value, step, max, onChange }: { id: string; label: string; unit?: string; lead?: string; value: string; step: number; max: number; onChange: (value: string) => void }) {
  return (
    <div className="flex items-center gap-1">
      <ActionButton type="button" tip="Less" aria-label={`Less ${label}`} onClick={() => onChange(stepBy(value, -step, max))}>
        <MinusIcon />
      </ActionButton>
      {lead ? <span className="text-xs text-muted-foreground">{lead}</span> : null}
      <Input id={id} aria-label={label} type="number" inputMode="decimal" step="0.01" min="0.01" max={max} required className="min-w-0 text-center" value={value} onChange={(e) => onChange(e.target.value)} />
      {unit ? <span className="text-xs text-muted-foreground">{unit}</span> : null}
      <ActionButton type="button" tip="More" aria-label={`More ${label}`} onClick={() => onChange(stepBy(value, step, max))}>
        <PlusIcon />
      </ActionButton>
    </div>
  );
}

const STEP_TITLE = "text-sm font-medium text-muted-foreground";
const LINE = "grid items-center gap-3 border-t pt-3 sm:grid-cols-[1fr_13rem]";

/** `size` null makes a new one. */
function MealSizeDialog({ size, options, onClose }: { size: MealSizeRow | null; options: MealSizeOptions; onClose: () => void }) {
  // null until typed: a new size is named after its plan and portion.
  const [typedName, setName] = useState(size?.name ?? null);
  const [description, setDescription] = useState(size?.description ?? "");
  const [planId, setPlanId] = useState(size?.planId ?? "");
  const [tier, setTier] = useState(size?.tier ?? "");
  const [price, setPrice] = useState(size ? String(size.priceAed) : "");
  const [active, setActive] = useState(size?.active ?? true);
  const [items, setItems] = useState(() => (size ? size.items.map((i, key) => ({ key, category: i.category, mealTimeId: i.mealTimeId, gu: String(i.gu) as string | null })) : []));
  const [opened, setOpened] = useState(false);
  const plan = options.plans.find((p) => p.id === planId);
  const sizeName = plan?.sizes.find((s) => s.key === tier)?.name ?? (size && tier === size.tier ? size.sizeName : "");
  const name = typedName ?? (plan && sizeName ? `${plan.name} ${sizeName}` : "");
  const linked = options.categories.filter((c) => c.planKeys.includes(plan?.key ?? ""));
  // Items another plan cannot hold stay in state, so switching back restores them. The saved plan keeps all of its own.
  const shown = items.filter((i) => planId === size?.planId || linked.some((c) => c.key === i.category));
  const meals = options.categories.filter((c) => linked.includes(c) || shown.some((i) => i.category === c.key));
  // The times both the plan and the category allow. A time the saved size already has on the plan's side stays, so opening it never loses its pick.
  const timesFor = (category: string) => {
    const saved = planId === size?.planId ? size?.items.find((i) => i.category === category)?.mealTimeId : undefined;
    const allowed = options.categories.find((c) => c.key === category)?.mealTimeIds ?? [];
    return options.mealTimes.filter((t) => (plan?.mealTimeIds.includes(t.id) || t.id === saved) && (!allowed.length || allowed.includes(t.id)));
  };
  const timeOf = (category: string) => (timesFor(category).find((t) => t.key === category) ?? timesFor(category)[0])?.id ?? "";
  // A pick the plan or category no longer allows falls back to the default.
  const timeFor = (i: (typeof items)[number]) => (timesFor(i.category).some((t) => t.id === i.mealTimeId) ? i.mealTimeId : timeOf(i.category));
  const set = (key: number, patch: Partial<(typeof items)[number]>) => setItems((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const toggle = (category: string) =>
    setItems((rows) =>
      rows.some((r) => r.category === category)
        ? rows.filter((r) => r.category !== category)
        : addInOrder(rows, { key: Math.max(-1, ...rows.map((r) => r.key)) + 1, category, mealTimeId: timeOf(category), gu: null }, options.categories.map((c) => c.key)),
    );
  // Changed amounts belong to one size: another size starts from its own scale again.
  const pickSize = (key: string) => {
    if (key === tier) return;
    setTier(key);
    setItems((rows) => rows.map((r) => ({ ...r, gu: size && key === size.tier ? (size.items.find((i) => i.category === r.category)?.gu.toString() ?? null) : null })));
  };
  const pickPlan = (id: string) => {
    setPlanId(id);
    if (!options.plans.find((p) => p.id === id)?.sizes.some((s) => s.key === tier)) pickSize("");
  };
  const perGu = (category: string) => options.categories.find((c) => c.key === category)?.servingsPerGu ?? 0;
  const scale = plan?.sizes.find((s) => s.key === tier)?.scale ?? 1;
  // A full serving of the category, times the size's scale.
  const autoGu = (category: string) => (perGu(category) ? round2(scale / perGu(category)) : 1);
  const guOf = (i: (typeof items)[number]) => i.gu ?? String(autoGu(i.category));
  const changed = shown.some((i) => Number(guOf(i)) !== autoGu(i.category));
  const labelOf = (category: string) => options.categories.find((c) => c.key === category)?.label ?? category;
  // A repeated category can only be put right in the open list.
  const stuck = new Set(shown.map((i) => i.category)).size !== shown.length;
  const open = opened || stuck;
  const count = new Set(shown.map((i) => i.category)).size;
  const kcalPerServing = (category: string) => options.categories.find((c) => c.key === category)?.kcal[plan?.key ?? ""];
  const servingsOfItem = (i: (typeof items)[number]) => Number(guOf(i)) * perGu(i.category);
  const dayKcal = calorieRange(shown.map((i) => ({ servings: servingsOfItem(i), kcal: kcalPerServing(i.category) ?? [] })));
  const noRecipe = shown.filter((i) => !kcalPerServing(i.category)).map((i) => labelOf(i.category));
  const servings = round2(shown.reduce((sum, i) => sum + Number(guOf(i)) * perGu(i.category), 0));
  const save = async () => {
    const refused = { ok: false as const, code: "invalid", message: "Pick a plan and portion, and give every item its own category from that plan and a meal time." };
    if (!planId || !tier || !shown.length || shown.some((i) => !timeFor(i))) return refused;
    const data = { name, description, planId, tier, priceAed: Number(price), active, items: shown.map((i) => ({ category: i.category, mealTimeId: timeFor(i), gu: Number(guOf(i)) })) };
    const res = size ? await updateMealSizeFn({ data: { id: size.id, ...data } }) : await createMealSizeFn({ data });
    return !res.ok && res.code === "invalid" ? refused : res;
  };
  return (
    <FormDialog
      title={size ? `Edit ${size.name}` : "New meal size"}
      description={
        size
          ? `As saved, a day with every meal time costs ${aed(size.fullDayAed)}. Changing the items also changes the portions and calories shown, including on the public menu.`
          : "What one customer gets each day on a plan, and what it costs."
      }
      label={size ? "Save" : "Add meal size"}
      run={save}
      success={size ? "Meal size saved" : "Meal size added"}
      onClose={onClose}
    >
      <div data-wide-form className="grid items-start gap-x-8 gap-y-4 lg:grid-cols-2">
        <div className="grid content-start gap-4">
          <h3 className={STEP_TITLE}>1 · Choose a plan</h3>
          <div role="group" aria-label="Plan" className="flex flex-wrap gap-2">
            {options.plans.filter((p) => p.active || p.id === size?.planId).map((p) => (
              <Button key={p.id} type="button" variant={p.id === planId ? "default" : "outline"} aria-pressed={p.id === planId} onClick={() => pickPlan(p.id)}>
                {p.name}
              </Button>
            ))}
          </div>
          <h3 className={STEP_TITLE}>2 · Choose the meals in one day</h3>
          <div role="group" aria-label="Meals" className="flex flex-wrap gap-2">
            {meals.map((c) => {
              const on = shown.some((i) => i.category === c.key);
              return (
                <Button key={c.key} type="button" variant={on ? "default" : "outline"} aria-pressed={on} onClick={() => toggle(c.key)}>
                  {`${on ? "✓" : "+"} ${c.label}`}
                </Button>
              );
            })}
          </div>
          {shown.length ? (
            <div role="group" aria-label="Meal times" className="grid gap-2">
              {shown.map((i) => (
                <div key={i.key} className="grid items-center gap-2 text-sm sm:grid-cols-[1fr_13rem]">
                  <span>{`${labelOf(i.category)} is delivered at`}</span>
                  {timesFor(i.category).length > 1 ? (
                    <Choice id={`ms-time-${i.key}`} value={timeFor(i)} placeholder="Meal time" onChange={(mealTimeId) => set(i.key, { mealTimeId })} options={timesFor(i.category).map((t) => ({ value: t.id, label: t.label }))} />
                  ) : timesFor(i.category).length ? (
                    <span className="font-medium">{timesFor(i.category)[0].label}</span>
                  ) : (
                    <span className="text-xs text-warning">{`No time fits. Tick one on the plan that ${labelOf(i.category)} can be delivered at.`}</span>
                  )}
                </div>
              ))}
            </div>
          ) : null}
          <h3 className={STEP_TITLE}>3 · Choose the portion size and price</h3>
          <div role="group" aria-label="Portion" className="grid auto-cols-fr grid-flow-col gap-2">
            {plan?.sizes.map((s) => (
              <Button key={s.key} type="button" variant={s.key === tier ? "default" : "outline"} aria-pressed={s.key === tier} onClick={() => pickSize(s.key)}>
                {s.name}
              </Button>
            ))}
          </div>
          <div className={LINE}>
            <span className="text-sm">Price per day</span>
            <Stepper id="ms-price" label="Price per day" lead="AED" value={price} step={5} max={10_000} onChange={setPrice} />
          </div>
        </div>
        <div className="grid content-start gap-4">
          {tier && shown.length ? (
            <div className="grid gap-1 border-t pt-3">
              <Button type="button" variant="ghost" className="justify-between px-0" aria-expanded={open} onClick={() => setOpened(!opened)} suffix={open ? <ChevronUpIcon /> : <ChevronDownIcon />}>
                {changed ? "Amounts: changed by you" : `Amounts: ${sizeName} (${Math.round(scale * 100)}% of a full serving)`}
              </Button>
              <p className="text-xs text-muted-foreground">
                {open ? "GU is how we measure food. 1 GU is one snack-sized portion." : shown.map((i) => `${labelOf(i.category)} ${guOf(i)} GU`).join(" · ")}
              </p>
              {open && changed ? (
                <Button type="button" variant="outline" className="justify-self-start" onClick={() => setItems((rows) => rows.map((r) => ({ ...r, gu: null })))}>
                  Reset to {sizeName} amounts
                </Button>
              ) : null}
            </div>
          ) : null}
          {(open && tier ? shown : []).map((i) => {
            const label = options.categories.find((c) => c.key === i.category)?.label ?? i.category;
            const repeated = shown.filter((r) => r.category === i.category).length > 1;
            const per = perGu(i.category);
            return (
              <div key={i.key} role="group" aria-label={label} className={LINE}>
                <div className="grid gap-1">
                  <span className="flex items-center gap-1 text-sm">
                    {label}
                    {repeated ? (
                      <ActionButton type="button" tip="Remove item" aria-label={`Remove this ${label}`} onClick={() => setItems((rows) => rows.filter((r) => r.key !== i.key))}>
                        <Trash2Icon />
                      </ActionButton>
                    ) : null}
                  </span>
                  {per ? <span className="text-xs text-muted-foreground">{conversionText(per)}</span> : null}
                </div>
                <div className="grid gap-1">
                  <Stepper id={`ms-gu-${i.key}`} label={`${label} GU`} unit="GU" value={guOf(i)} step={0.25} max={100} onChange={(gu) => set(i.key, { gu })} />
                  {per && Number(guOf(i)) > 0 ? <span className="text-center text-xs text-success">{`Customer gets ${servingsText(round2(Number(guOf(i)) * per))}`}</span> : null}
                  {Number(guOf(i)) > 0 ? (
                    <span className="text-center text-xs text-muted-foreground">
                      {kcalPerServing(i.category) ? `about ${kcalRangeText(calorieRange([{ servings: servingsOfItem(i), kcal: kcalPerServing(i.category)! }]))}` : "no recipe yet"}
                    </span>
                  ) : null}
                </div>
              </div>
            );
          })}
          {tier && shown.length ? (
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {`Calories a day: ${dayKcal[1] ? kcalRangeText(dayKcal) : "no recipe yet"}`}
              {dayKcal[1] && noRecipe.length ? ` (no recipe yet for ${noRecipe.join(", ")})` : ""}
            </p>
          ) : null}
          <Field id="ms-name" label="Name">
            <Input id="ms-name" required maxLength={128} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field id="ms-description" label="Description">
            <Textarea id="ms-description" maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={active} onCheckedChange={(v) => setActive(v === true)} />
            Active
          </label>
          <p className="border-t pt-3 text-xs text-muted-foreground">
            {!count ? "Choose at least one meal." : sizeName && price ? `${sizeName}: ${count} ${count === 1 ? "meal" : "meals"}, ${servingsText(servings)}, AED ${price} a day` : "Choose a portion size and a price."}
          </p>
        </div>
      </div>
    </FormDialog>
  );
}
