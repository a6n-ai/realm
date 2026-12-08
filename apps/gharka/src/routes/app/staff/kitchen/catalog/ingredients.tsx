import { DeniedState, ErrorState } from "@foundry/console/error-state";
import { FormError } from "@foundry/console/form-error";
import { ListSkeleton } from "@foundry/console/list-skeleton";
import { ResourceTable } from "@foundry/console/resource-table";
import { SearchInput, Toolbar } from "@foundry/console/toolbar";
import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { toast } from "@foundry/ui/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { aed, VegMark } from "../../../../../components/kitchen/format";
import { Panel } from "../../../../../components/page/panel";
import { ResponsiveDialog } from "../../../../../components/responsive-dialog";
import { errorText } from "../../../../../lib/error-copy";
import { costPer100gServed } from "../../../../../lib/kitchen/nutrition";
import { ingredientsFn, updateIngredientFn } from "../../../../../lib/kitchen/kitchen.fns";
import type { IngredientRow } from "../../../../../lib/kitchen/service";

export const Route = createFileRoute("/app/staff/kitchen/catalog/ingredients")({
  loader: () => ingredientsFn(),
  pendingComponent: () => <ListSkeleton />,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: IngredientsPage,
});

function IngredientsPage() {
  const data = Route.useLoaderData();
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<IngredientRow | null>(null);
  if (!data) return <DeniedState />;
  const needle = q.trim().toLowerCase();
  const rows = needle ? data.ingredients.filter((i) => `${i.name} ${i.key} ${i.group}`.toLowerCase().includes(needle)) : data.ingredients;

  return (
    <div className="grid gap-2 pb-8">
      <Toolbar search={<SearchInput value={q} onChange={setQ} placeholder="Search ingredients" />} />
      <Panel>
        <ResourceTable
          label="Ingredients"
          rows={rows}
          rowKey={(i) => i.id}
          rowLabel={(i) => i.name}
          menu={data.canEdit ? (i) => [{ label: "Edit price and yield", onSelect: () => setEditing(i) }] : undefined}
          empty={needle ? "No ingredient matches that search." : "No ingredients yet. Import the workbook to add them."}
          columns={[
            { header: "Ingredient", kind: "name", cell: (i) => (
              <span className="flex items-center gap-2">
                <VegMark veg={i.veg} />
                {i.name}
              </span>
            ) },
            { header: "Group", secondary: true, cell: (i) => i.group },
            { header: "kcal /100 g", numeric: true, cell: (i) => i.per100g.kcal },
            { header: "P / C / F", numeric: true, secondary: true, cell: (i) => `${i.per100g.protein} / ${i.per100g.carbs} / ${i.per100g.fat}` },
            { header: "Buy /kg", numeric: true, cell: (i) => aed(i.buyAedPerKg) },
            { header: "Yield", numeric: true, secondary: true, cell: (i) => `${i.yieldPct}%` },
            { header: "Cost /100 g served", numeric: true, cell: (i) => aed(i.costPer100g) },
            { header: "Dishes", numeric: true, secondary: true, cell: (i) => i.usedIn },
          ]}
        />
      </Panel>
      {editing ? <EditIngredientDialog key={editing.id} ingredient={editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function EditIngredientDialog({ ingredient, onClose }: { ingredient: IngredientRow; onClose: () => void }) {
  const router = useRouter();
  const [price, setPrice] = useState(String(ingredient.buyAedPerKg));
  const [yieldPct, setYieldPct] = useState(String(ingredient.yieldPct));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const preview = Number(price) >= 0 && Number(yieldPct) > 0 ? costPer100gServed({ buyPerKg: Number(price) * 100, yield: Number(yieldPct) * 10 }) : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await updateIngredientFn({ data: { id: ingredient.id, buyAedPerKg: Number(price), yieldPct: Number(yieldPct) } });
      if (!res.ok) return setError(errorText(new Error(res.code)));
      toast.success(`${ingredient.name} updated`);
      onClose();
      await router.invalidate();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title={`Edit ${ingredient.name}`} description="Dish costs and margins use these straight away.">
      <form onSubmit={submit} className="grid gap-4">
        <div className="grid gap-2">
          <Label htmlFor="ing-price">Buying price, AED per kg (raw)</Label>
          <Input id="ing-price" type="number" inputMode="decimal" step="0.01" min="0" required value={price} onChange={(e) => setPrice(e.target.value)} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="ing-yield">Yield, % of raw weight that is served</Label>
          <Input id="ing-yield" type="number" inputMode="decimal" step="0.1" min="0.1" required value={yieldPct} onChange={(e) => setYieldPct(e.target.value)} />
        </div>
        <p className="text-sm text-muted-foreground">Cost per 100 g served: {preview === null ? "—" : aed(preview)}</p>
        <FormError error={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
}
