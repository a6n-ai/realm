import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { Note, NoteAction, NoteContent } from "@foundry/ui/admin/note";
import { SearchTabs } from "@foundry/ui/admin/search-tabs";
import { ActionButton, StatusBadge } from "../../../../components/page/row-actions";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Input } from "@foundry/ui/admin/input";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { ChefHatIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Choice, Field } from "../../../../components/customers/forms";
import { DishDialog } from "../../../../components/kitchen/dish-dialog";
import { RecipeCopy } from "../../../../components/kitchen/recipe-copy";
import { type CompareRow, ComparePanel, NutritionCards, RecipeTable } from "../../../../components/kitchen/dish-panels";
import { VegMark } from "../../../../components/kitchen/format";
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
      : [{ label: "Kitchen", to: "/app/staff/kitchen" }, { label: "Weekly menus", to: "/app/staff/kitchen", search: { view: "day", date } }, { label: title }];
  return <PageHeader title={title} crumbs={crumbs} heading={heading} badge={badge} actions={actions} />;
}

function DishPage() {
  const data = Route.useLoaderData();
  const { date, from, plan: planParam } = Route.useSearch();
  const [editing, setEditing] = useState<"dish" | "plans" | null>(null);
  const [recipe, setRecipe] = useState<{ plan: PlanRow; add: boolean } | null>(null);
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
      <ConsoleLink to="/app/staff/kitchen" search={{ view: "day", date }} className={LINK}>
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
  const plan = recipePlans.find((p) => p.key === planParam) ?? recipePlans[0];
  const size = data.sizes.find((s) => s.key === data.tier);
  const sizeName = size?.name ?? data.tier;
  const planLines = plan ? dish.lines.filter((l) => l.planKey === plan.key) : [];
  const isOffered = plan ? dish.planKeys.includes(plan.key) : false;
  const b = plan ? dish.breakdown[plan.key] : undefined;
  const to = (key: string) => ({ to: `/app/staff/kitchen/dishes/${dish.code}`, search: { date, from, tier: data.tier, plan: key } });
  const compare: CompareRow[] = offered.map((p) => {
    const bd = dish.breakdown[p.key];
    const hasLines = dish.lines.some((l) => l.planKey === p.key);
    return { key: p.key, name: p.name, kcal: hasLines ? bd.totals.kcal : null, peerMedian: bd.peerMedian, warned: bd.warnings.length > 0, selected: p.key === plan?.key };
  });
  const dietName = dish.veg ? "Vegetarian" : "Non-vegetarian";
  const facts: [string, ReactNode][] = [
    ["Code", <span key="c" className="font-mono text-sm">{dish.code}</span>],
    ["Meal", data.categories.find((c) => c.key === dish.category)?.label ?? "—"],
    ["Cycle day", dish.cycleDay ? `Day ${dish.cycleDay}` : "Added in app"],
    ["Region", dish.region ?? "—"],
    [
      "Diet",
      <span key="d" className="inline-flex items-center gap-2">
        <VegMark veg={dish.veg} /> {dietName}
      </span>,
    ],
  ];

  return (
    <>
      <DishHeader
        title={dish.name}
        heading={
          <h1 className="flex min-w-0 items-center gap-2 text-3xl font-semibold tracking-tight">
            <VegMark veg={dish.veg} /> <span className="min-w-0 break-words">{dish.name}</span>
          </h1>
        }
        badge={
          <>
            <StatusBadge active={dish.active} />
            <Badge variant="gray" contrast="low">
              {dish.veg ? "Veg" : "Non-veg"}
            </Badge>
          </>
        }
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
        <section aria-label="Dish facts" className="grid gap-4 rounded-xl border bg-card p-4">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3 lg:grid-cols-5">
            {facts.map(([label, value]) => (
              <div key={label} className="grid min-w-0 gap-1">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-sm">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap items-center gap-2 border-t pt-4">
            <span className="text-xs text-muted-foreground">Offered to</span>
            {offered.length ? (
              offered.map((p) => (
                <ConsoleLink key={p.key} {...to(p.key)} className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Badge variant="gray" contrast="low">
                    {p.name}
                  </Badge>
                </ConsoleLink>
              ))
            ) : (
              <span className="text-sm text-muted-foreground">Not on any plan yet.</span>
            )}
          </div>
          {dish.description ? <p className="max-w-2xl text-sm">{dish.description}</p> : null}
        </section>

        {plan ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="-mx-3 min-w-0">
              <SearchTabs param="plan" tabs={recipePlans.map((p) => ({ value: p.key, label: p.name }))} />
            </div>
            <nav aria-label="Portion" className="flex shrink-0 items-center gap-1 sm:pb-2">
              <span className="mr-1 text-xs text-muted-foreground">Portion</span>
              {data.sizes.map((s) => (
                <ConsoleLink key={s.key} to={`/app/staff/kitchen/dishes/${dish.code}`} search={{ date, from, tier: s.key, plan: plan.key }} data-active={s.key === data.tier} aria-current={s.key === data.tier ? "page" : undefined} className={TAB_LINK}>
                  {s.name}
                </ConsoleLink>
              ))}
            </nav>
          </div>
        ) : null}

        {!plan ? (
          <Panel flush>
            <EmptyState icon={ChefHatIcon} title="Not on any plan yet" description="Plans are added by staff who can edit the kitchen." />
          </Panel>
        ) : !isOffered ? (
          <Panel flush>
            <EmptyState
              icon={ChefHatIcon}
              title={planLines.length ? `${dish.name} is not offered on ${plan.name}` : `No recipe for ${plan.name} yet`}
              description={planLines.length ? "Its saved recipe is kept. Add the dish to the plan to serve it." : "Save a recipe first, then add the dish to the plan."}
              action={
                data.canEdit ? (
                  <div className="flex flex-wrap justify-center gap-2">
                    {planLines.length ? <Button onClick={() => setEditing("plans")}>Add to {plan.name}</Button> : null}
                    <Button variant="outline" onClick={() => setRecipe({ plan, add: !planLines.length })}>
                      {planLines.length ? "Edit recipe" : "Add recipe"}
                    </Button>
                  </div>
                ) : null
              }
            />
          </Panel>
        ) : (
          <>
            {b && b.warnings.length ? (
              <div className="grid gap-2">
                {b.warnings.map((w) => (
                  <Note key={w.text} variant="warning" fill>
                    <NoteContent>{w.text}</NoteContent>
                    {w.kind === "no_recipe" && data.canEdit ? (
                      <NoteAction>
                        <Button size="sm" variant="outline" onClick={() => setRecipe({ plan, add: true })}>
                          Add recipe
                        </Button>
                      </NoteAction>
                    ) : null}
                  </Note>
                ))}
              </div>
            ) : null}
            {b && planLines.length ? <NutritionCards b={b} size={sizeName} /> : null}
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
              <RecipeTable
                title={`${plan.name} recipe`}
                sizeName={sizeName}
                lines={planLines.map((l) => ({ ingredient: l.ingredient, role: ROLE[l.role as RecipeRole] ?? l.role, grams: l.grams[data.tier], kcal: l.kcal, share: l.share }))}
                actions={
                  data.canEdit ? (
                    <>
                      <Button size="sm" variant="outline" aria-label={`Edit ${plan.name} recipe`} onClick={() => setRecipe({ plan, add: false })} disabled={!planLines.length}>
                        Edit recipe
                      </Button>
                      <Button size="sm" variant="outline" aria-label={`Add ingredient to ${plan.name} recipe`} onClick={() => setRecipe({ plan, add: true })} prefix={<PlusIcon />}>
                        Add ingredient
                      </Button>
                    </>
                  ) : null
                }
              />
              <ComparePanel rows={compare} sizeName={sizeName} to={to} />
            </div>
          </>
        )}

        {editing === "dish" ? <DishDialog dish={dish} categories={data.categories} cycleDays={data.cycleDays} onClose={() => setEditing(null)} /> : null}
        {editing === "plans" ? <PlansDialog dish={dish} plans={data.plans} onClose={() => setEditing(null)} /> : null}
        {recipe ? <RecipeDialog key={`${recipe.plan.key}-${recipe.add}`} dish={dish} plan={recipe.plan} plans={data.plans} adding={recipe.add} ingredients={data.ingredients} onClose={() => setRecipe(null)} /> : null}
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

function RecipeDialog({ dish, plan, plans, adding, ingredients, onClose }: { dish: DishDetail; plan: PlanRow; plans: PlanRow[]; adding: boolean; ingredients: IngredientRow[]; onClose: () => void }) {
  const [lines, setLines] = useState(() => {
    const own = dish.lines.filter((l) => l.planKey === plan.key).map((l, key) => ({ key, ingredientId: l.ingredientId, role: l.role, grams: String(l.base) }));
    return adding ? [...own, { key: own.length, ingredientId: "", role: "", grams: "" }] : own;
  });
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
      <RecipeCopy dish={dish} plan={plan} plans={plans} filled={lines.some((l) => l.ingredientId || l.grams)} onCopy={(copied) => setLines(copied.map((l, key) => ({ key, ...l })))} />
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
