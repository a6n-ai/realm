import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Pager } from "@foundry/ui/admin/pager";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Input } from "@foundry/ui/admin/input";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { Choice, Field } from "../../../../../components/customers/forms";
import { aed, VegMark } from "../../../../../components/kitchen/format";
import { FormDialog } from "../../../../../components/page/form-dialog";
import { Panel } from "@foundry/ui/admin/panel";
import { ListToolbar } from "../../../../../components/page/list-toolbar";
import { filterRows, listSearch, usePaged } from "../../../../../components/page/paging";
import { RowActions, StatusBadge } from "../../../../../components/page/row-actions";
import { setActiveFn } from "../../../../../lib/catalog/catalog.fns";
import { errorText } from "../../../../../lib/error-copy";
import { createIngredientFn, editIngredientFn, ingredientsFn } from "../../../../../lib/kitchen/kitchen.fns";
import { costPer100gServed } from "../../../../../lib/kitchen/nutrition";
import { INGREDIENT_GROUPS } from "../../../../../lib/kitchen/schemas";
import type { IngredientRow } from "../../../../../lib/kitchen/service";

export const Route = createFileRoute("/app/staff/kitchen/catalog/ingredients")({
  validateSearch: (s: Record<string, unknown>) => listSearch(s, "group", "veg", "status"),
  loader: () => ingredientsFn(),
  pendingComponent: IngredientsLoading,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: IngredientsPage,
});

function IngredientsLoading() {
  return (
    <div className="grid gap-2">
      <ListToolbar placeholder="Search ingredients" />
      <PageLoading layout="list" className="px-4 pb-4" />
    </div>
  );
}

function IngredientsPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  // null: closed; "new": adding.
  const [editing, setEditing] = useState<IngredientRow | "new" | null>(null);
  const paged = usePaged(
    filterRows(data?.ingredients ?? [], search, (i) => [`${i.name} ${i.key} ${i.group}`], {
      group: (i, v) => i.group === v,
      veg: (i, v) => i.veg === (v === "veg"),
      status: (i, v) => i.active === (v === "active"),
    }),
  );
  if (!data) return <DeniedState />;

  return (
    <div className="grid gap-2 pb-8">
      <ListToolbar
        placeholder="Search ingredients"
        facets={[
          { key: "group", label: "Group", options: INGREDIENT_GROUPS.map((g) => ({ value: g, label: g })) },
          { key: "veg", label: "Diet", options: [{ value: "veg", label: "Vegetarian" }, { value: "nonveg", label: "Non-vegetarian" }] },
          { key: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "retired", label: "Retired" }] },
        ]}
      >
        {data.canEdit ? (
          <Button onClick={() => setEditing("new")} prefix={<PlusIcon />}>
            New ingredient
          </Button>
        ) : null}
      </ListToolbar>
      <Panel>
        <ResourceTable
          label="Ingredients"
          rows={paged.rows}
          offset={paged.offset}
          rowKey={(i) => i.id}
          empty={data.ingredients.length ? "No ingredient matches that search." : "No ingredients yet. Add one, or import the workbook."}
          columns={[
            { header: "Ingredient", kind: "name", cell: (i) => (
              <span className="flex items-center gap-2 whitespace-normal">
                <VegMark veg={i.veg} />
                {i.name}
              </span>
            ) },
            { header: "Group", secondary: true, cell: (i) => i.group },
            { header: "kcal /100 g", numeric: true, secondary: true, cell: (i) => i.per100g.kcal },
            { header: "P / C / F", numeric: true, secondary: true, cell: (i) => `${i.per100g.protein} / ${i.per100g.carbs} / ${i.per100g.fat}` },
            { header: "Buy /kg", numeric: true, secondary: true, cell: (i) => aed(i.buyAedPerKg) },
            { header: "Yield", numeric: true, secondary: true, cell: (i) => `${i.yieldPct}%` },
            { header: "Cost /100 g served", numeric: true, secondary: true, cell: (i) => aed(i.costPer100g) },
            { header: "Dishes", numeric: true, secondary: true, cell: (i) => i.usedIn },
            { header: "Status", cell: (i) => <StatusBadge active={i.active} /> },
            ...(data.canEdit
              ? [{ header: "Actions", numeric: true, cell: (i: IngredientRow) => <RowActions noun="ingredient" active={i.active} onEdit={() => setEditing(i)} setActive={(active) => setActiveFn({ data: { kind: "ingredient", id: i.id, active } })} /> }]
              : []),
          ]}
        />
      </Panel>
      <Pager page={paged.page} pages={paged.pages} />
      {editing ? <IngredientDialog ingredient={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

const MACROS = [
  ["kcal", "kcal"],
  ["protein", "Protein, g"],
  ["carbs", "Carbs, g"],
  ["fat", "Fat, g"],
  ["fibre", "Fibre, g"],
] as const;

function IngredientDialog({ ingredient, onClose }: { ingredient?: IngredientRow; onClose: () => void }) {
  const [form, setForm] = useState({
    name: ingredient?.name ?? "",
    group: (ingredient?.group ?? "") as (typeof INGREDIENT_GROUPS)[number] | "",
    // Off until staff say otherwise: a wrong "vegetarian" would let meat into a vegetarian dish.
    veg: ingredient?.veg ?? false,
    kcal: String(ingredient?.per100g.kcal ?? ""),
    protein: String(ingredient?.per100g.protein ?? ""),
    carbs: String(ingredient?.per100g.carbs ?? ""),
    fat: String(ingredient?.per100g.fat ?? ""),
    fibre: String(ingredient?.per100g.fibre ?? ""),
    price: String(ingredient?.buyAedPerKg ?? ""),
    yieldPct: String(ingredient?.yieldPct ?? 100),
    menuWording: ingredient?.menuWording ?? "",
  });
  const set = (k: Exclude<keyof typeof form, "veg" | "group">) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const preview = Number(form.price) >= 0 && Number(form.yieldPct) > 0 ? costPer100gServed({ buyPerKg: Number(form.price) * 100, yield: Number(form.yieldPct) * 10 }) : null;
  const save = () => {
    // The server refuses an empty group.
    const data = {
      name: form.name,
      group: form.group as (typeof INGREDIENT_GROUPS)[number],
      veg: form.veg,
      per100g: { kcal: Number(form.kcal), protein: Number(form.protein), carbs: Number(form.carbs), fat: Number(form.fat), fibre: Number(form.fibre) },
      buyAedPerKg: Number(form.price),
      yieldPct: Number(form.yieldPct),
      menuWording: form.menuWording || undefined,
    };
    return ingredient ? editIngredientFn({ data: { id: ingredient.id, ...data } }) : createIngredientFn({ data });
  };

  return (
    <FormDialog<{ ok: true }>
      title={ingredient ? `Edit ${ingredient.name}` : "New ingredient"}
      description="Nutrition is per 100 g as served. Dish figures use it straight away."
      label={ingredient ? "Save" : "Add ingredient"}
      run={save}
      success={ingredient ? "Ingredient saved" : "Ingredient added"}
      onClose={onClose}
    >
      <Field id="ing-name" label="Name">
        <Input id="ing-name" required maxLength={128} value={form.name} onChange={set("name")} />
      </Field>
      <Field id="ing-group" label="Group">
        <Choice id="ing-group" value={form.group} onChange={(group) => setForm({ ...form, group })} placeholder="Pick a group" options={INGREDIENT_GROUPS.map((g) => ({ value: g, label: g }))} />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={form.veg} onCheckedChange={(v) => setForm({ ...form, veg: v === true })} />
        Vegetarian
      </label>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {MACROS.map(([k, label]) => (
          <Field key={k} id={`ing-${k}`} label={label}>
            <Input id={`ing-${k}`} type="number" inputMode="decimal" step="0.1" min="0" max={k === "kcal" ? 900 : 100} required value={form[k]} onChange={set(k)} />
          </Field>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="ing-price" label="Buying price, AED per kg (raw)">
          <Input id="ing-price" type="number" inputMode="decimal" step="0.01" min="0" required value={form.price} onChange={set("price")} />
        </Field>
        <Field id="ing-yield" label="Yield, % of raw weight served">
          <Input id="ing-yield" type="number" inputMode="decimal" step="0.1" min="0.1" required value={form.yieldPct} onChange={set("yieldPct")} />
        </Field>
      </div>
      <p className="text-sm text-muted-foreground">Cost per 100 g served: {preview === null ? "—" : aed(preview)}</p>
      <Field id="ing-wording" label="Menu wording (optional)">
        <Input id="ing-wording" maxLength={128} value={form.menuWording} onChange={set("menuWording")} />
      </Field>
    </FormDialog>
  );
}
