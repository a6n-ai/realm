import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { ActionButton } from "../../../../components/page/row-actions";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Input } from "@foundry/ui/admin/input";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { ChefHatIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Choice, Field } from "../../../../components/customers/forms";
import { DishDialog } from "../../../../components/kitchen/dish-dialog";
import { aed, VegMark } from "../../../../components/kitchen/format";
import { LINK, TAB_LINK } from "../../../../components/link-class";
import { EmptyState } from "../../../../components/page/empty-state";
import { FormDialog } from "../../../../components/page/form-dialog";
import { Panel } from "@foundry/ui/admin/panel";
import { type Crumb, PageHeader } from "../../../../components/shell/page-header";
import { saveRecipeFn, setDishPlansFn } from "../../../../lib/catalog/catalog.fns";
import { RECIPE_ROLES, type RecipeRole } from "../../../../lib/catalog/schemas";
import { errorText } from "../../../../lib/error-copy";
import { ingredientsFn, kitchenDishFn } from "../../../../lib/kitchen/kitchen.fns";
import { dishSearch } from "../../../../lib/kitchen/schemas";
import { type DishDetail, type IngredientRow, pickableIngredients, type PlanRow } from "../../../../lib/kitchen/service";

export const Route = createFileRoute("/app/staff/kitchen/dishes/$code")({
  validateSearch: dishSearch,
  loaderDeps: ({ search }) => ({ tier: search.tier }),
  loader: async ({ params, deps }) => {
    const [data, pantry] = await Promise.all([kitchenDishFn({ data: { code: params.code, tier: deps.tier } }), ingredientsFn()]);
    return data && { ...data, ingredients: pantry?.ingredients ?? [] };
  },
  pendingComponent: () => (
    <>
      <DishHeader title="Dish" />
      <ListSkeleton />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return (
      <>
        <DishHeader title="Dish" />
        <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />
      </>
    );
  },
  component: DishPage,
});

const ROLE: Record<RecipeRole, string> = { C: "Carb", F: "Flavour", P: "Protein", V: "Veg", B: "Base" };

// The layout steps aside for dish pages: the dish is the title, and the crumbs lead back to where it was opened from.
function DishHeader({ title, heading, badge, actions }: { title: string; heading?: ReactNode; badge?: ReactNode; actions?: ReactNode }) {
  const { date, from } = Route.useSearch();
  const crumbs: Crumb[] =
    from === "dishes"
      ? [{ label: "Catalog", to: "/app/staff/kitchen/catalog" }, { label: "Dishes & Categories", to: "/app/staff/kitchen/catalog/dishes" }, { label: title }]
      : [{ label: "Kitchen", to: "/app/staff/kitchen" }, { label: "Weekly menus", to: "/app/staff/kitchen", search: date ? { date } : undefined }, { label: title }];
  return <PageHeader title={title} crumbs={crumbs} heading={heading} badge={badge} actions={actions} />;
}

function DishPage() {
  const data = Route.useLoaderData();
  const { date, from } = Route.useSearch();
  const [editing, setEditing] = useState<"dish" | "plans" | null>(null);
  const [recipe, setRecipe] = useState<PlanRow | null>(null);
  if (!data)
    return (
      <>
        <DishHeader title="Dish" />
        <DeniedState />
      </>
    );
  const dish = data.dish;
  const back =
    from === "dishes" ? (
      <ConsoleLink to="/app/staff/kitchen/catalog/dishes" className={LINK}>
        Back to dishes
      </ConsoleLink>
    ) : (
      <ConsoleLink to="/app/staff/kitchen" search={{ date }} className={LINK}>
        Back to weekly menus
      </ConsoleLink>
    );
  if (!dish)
    return (
      <>
        <DishHeader title="Dish not found" />
        <Panel>
          <EmptyState icon={ChefHatIcon} title="Dish not found" description="It may have been removed by the last import." action={back} />
        </Panel>
      </>
    );
  const offered = data.plans.filter((p) => dish.planKeys.includes(p.key));
  // Staff see every plan: a plan can only be added once its recipe is saved.
  const recipePlans = data.canEdit ? data.plans : offered;

  return (
    <>
      <DishHeader
        title={dish.name}
        heading={
          <h1 className="flex min-w-0 items-center gap-2 text-3xl font-semibold tracking-tight">
            <VegMark veg={dish.veg} /> <span className="truncate">{dish.name}</span>
          </h1>
        }
        badge={dish.active ? null : <Badge variant="outline">Retired</Badge>}
        actions={
          data.canEdit ? (
            <>
              <Button variant="outline" onClick={() => setEditing("plans")}>
                Plans
              </Button>
              <Button variant="outline" onClick={() => setEditing("dish")}>
                Edit dish
              </Button>
            </>
          ) : null
        }
      />
      <div className="grid grid-cols-1 gap-6 px-4 pb-8">
        <div className="grid gap-2">
          <p className="text-sm text-muted-foreground">
            <span className="font-mono text-xs">{dish.code}</span> · {dish.cycleDay ? `Day ${dish.cycleDay}` : "Added in app"} · {data.categories.find((c) => c.code === dish.slot)?.label} · {dish.region ?? "—"}
          </p>
          <p className="text-sm text-muted-foreground">{offered.length ? `Plans: ${offered.map((p) => p.name).join(", ")}` : "Not on any plan yet."}</p>
          {dish.description ? <p className="max-w-2xl text-sm">{dish.description}</p> : null}
          <nav aria-label="Portion" className="flex gap-1">
            {data.sizes.map((s) => (
              <ConsoleLink key={s.key} to={`/app/staff/kitchen/dishes/${dish.code}`} search={{ date, from, tier: s.key }} data-active={s.key === data.tier} aria-current={s.key === data.tier ? "page" : undefined} className={TAB_LINK}>
                {s.name}
              </ConsoleLink>
            ))}
          </nav>
        </div>

        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {offered.map((p) => {
            const t = dish.byPlan[p.key];
            return (
              <div key={p.key} className="grid gap-1 rounded-xl border bg-card p-4">
                <dt className="text-sm font-medium">{p.name}</dt>
                <dd className="grid gap-0.5 text-sm tabular-nums">
                  <span className="text-lg font-semibold">{Math.round(t.kcal)} kcal</span>
                  <span className="text-muted-foreground">
                    P {t.protein.toFixed(1)} g · C {t.carbs.toFixed(1)} g · F {t.fat.toFixed(1)} g · Fibre {t.fibre.toFixed(1)} g
                  </span>
                  <span>Food cost {aed(t.costAed)}</span>
                </dd>
              </div>
            );
          })}
        </dl>

        {recipePlans.map((p) => (
          <section key={p.key} className="grid grid-cols-1 gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-medium">
                {p.name} recipe
                {dish.planKeys.includes(p.key) ? null : <Badge variant="outline">Not offered</Badge>}
              </h3>
              {data.canEdit ? (
                <Button size="sm" variant="outline" aria-label={`Edit ${p.name} recipe`} onClick={() => setRecipe(p)}>
                  Edit recipe
                </Button>
              ) : null}
            </div>
            <div className="-mx-4">
              <Panel>
                <ResourceTable
                  label={`${p.name} recipe`}
                  rows={dish.lines.filter((l) => l.planKey === p.key).map((l, i) => ({ ...l, i }))}
                  rowKey={(l) => String(l.i)}
                  empty="No recipe lines."
                  columns={[
                    { header: "Ingredient", kind: "name", cell: (l) => l.ingredient },
                    { header: "Role", cell: (l) => ROLE[l.role as RecipeRole] ?? l.role },
                    ...data.sizes.map((s) => ({ header: s.name, numeric: true, cell: (l: DishDetail["lines"][number]) => `${l.grams[s.key]} g` })),
                  ]}
                />
              </Panel>
            </div>
          </section>
        ))}

        {editing === "dish" ? <DishDialog dish={dish} categories={data.categories} onClose={() => setEditing(null)} /> : null}
        {editing === "plans" ? <PlansDialog dish={dish} plans={data.plans} onClose={() => setEditing(null)} /> : null}
        {recipe ? <RecipeDialog key={recipe.key} dish={dish} plan={recipe} ingredients={data.ingredients} onClose={() => setRecipe(null)} /> : null}
      </div>
    </>
  );
}

function PlansDialog({ dish, plans, onClose }: { dish: DishDetail; plans: PlanRow[]; onClose: () => void }) {
  // Starts from every linked plan, so a switched-off plan (not listed) keeps its link.
  const [on, setOn] = useState(() => new Set(dish.planKeys));
  const toggle = (key: string, checked: boolean) => {
    const next = new Set(on);
    if (checked) next.add(key);
    else next.delete(key);
    setOn(next);
  };
  return (
    <FormDialog title={`Plans for ${dish.name}`} description="A plan needs a saved recipe before it can get the dish." run={() => setDishPlansFn({ data: { dishId: dish.id, planKeys: [...on] } })} success="Plans saved" onClose={onClose}>
      <div className="grid gap-3">
        {plans.map((p) => (
          <label key={p.key} className="flex items-center gap-2 text-sm">
            <Checkbox checked={on.has(p.key)} onCheckedChange={(v) => toggle(p.key, v === true)} />
            {p.name}
            {dish.lines.some((l) => l.planKey === p.key) ? null : <span className="text-xs text-muted-foreground">no recipe yet</span>}
          </label>
        ))}
      </div>
    </FormDialog>
  );
}

function RecipeDialog({ dish, plan, ingredients, onClose }: { dish: DishDetail; plan: PlanRow; ingredients: IngredientRow[]; onClose: () => void }) {
  const [lines, setLines] = useState(() => dish.lines.filter((l) => l.planKey === plan.key).map((l, key) => ({ key, ingredientId: l.ingredientId, role: l.role, grams: String(l.base) })));
  type Draft = (typeof lines)[number];
  const change = (key: number, patch: Partial<Draft>) => setLines(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const inRecipe = dish.lines.filter((l) => l.planKey === plan.key).map((l) => l.ingredientId);
  const options = pickableIngredients(ingredients, inRecipe)
    .map((i) => ({ value: i.id, label: i.name }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const roles = RECIPE_ROLES.map((r) => ({ value: r, label: ROLE[r] }));

  return (
    <FormDialog
      title={`${plan.name} recipe`}
      description="Grams in one serving, at scale 1.00. Saving with no lines takes the dish off this plan."
      run={async () => {
        if (lines.some((l) => !l.role)) return { ok: false as const, code: "invalid", message: "Pick a role for every ingredient." };
        return saveRecipeFn({ data: { dishId: dish.id, planKey: plan.key, lines: lines.map((l) => ({ ingredientId: l.ingredientId, role: l.role as RecipeRole, grams: Number(l.grams) })) } });
      }}
      success="Recipe saved"
      onClose={onClose}
    >
      {lines.map((l) => (
        <div key={l.key} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_6rem_auto]">
          <div className="col-span-3 sm:col-span-1">
            <Field id={`rc-ing-${l.key}`} label="Ingredient">
              <Choice id={`rc-ing-${l.key}`} value={l.ingredientId} onChange={(ingredientId) => change(l.key, { ingredientId })} placeholder="Pick one" options={options} />
            </Field>
          </div>
          <Field id={`rc-role-${l.key}`} label="Role">
            <Choice id={`rc-role-${l.key}`} value={l.role} onChange={(role) => change(l.key, { role })} placeholder="Role" options={roles} />
          </Field>
          <Field id={`rc-g-${l.key}`} label="Grams">
            <Input id={`rc-g-${l.key}`} type="number" inputMode="decimal" step="0.1" min="0.1" max={5000} required value={l.grams} onChange={(e) => change(l.key, { grams: e.target.value })} />
          </Field>
          <ActionButton type="button" tip="Remove line" aria-label="Remove line" onClick={() => setLines(lines.filter((x) => x.key !== l.key))}>
            <Trash2Icon />
          </ActionButton>
        </div>
      ))}
      <Button type="button" variant="outline" className="justify-self-start" onClick={() => setLines([...lines, { key: Math.max(-1, ...lines.map((l) => l.key)) + 1, ingredientId: "", role: "", grams: "" }])} prefix={<PlusIcon />}>
        Add ingredient
      </Button>
    </FormDialog>
  );
}
