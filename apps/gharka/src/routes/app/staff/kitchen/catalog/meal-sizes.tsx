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
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { Choice, Field } from "../../../../../components/customers/forms";
import { aed } from "../../../../../components/kitchen/format";
import { FormDialog } from "../../../../../components/page/form-dialog";
import { Panel } from "@foundry/ui/admin/panel";
import { usePaged } from "../../../../../components/page/paging";
import { PlusIcon, TicketPercentIcon, Trash2Icon } from "lucide-react";
import { RowActions, StatusBadge } from "../../../../../components/page/row-actions";
import { mealSizesFn, setActiveFn, updateMealSizeFn } from "../../../../../lib/catalog/catalog.fns";
import type { MealSizeOptions, MealSizeRow } from "../../../../../lib/catalog/service";
import { errorText } from "../../../../../lib/error-copy";

export const Route = createFileRoute("/app/staff/kitchen/catalog/meal-sizes")({
  loader: () => mealSizesFn(),
  pendingComponent: MealSizesLoading,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: MealSizesPage,
});

function MealSizesHead({ q, setQ, children }: { q: string; setQ: (v: string) => void; children?: ReactNode }) {
  return <Toolbar search={<SearchInput value={q} onChange={setQ} placeholder="Search meal sizes" />}>{children}</Toolbar>;
}

function MealSizesLoading() {
  const [q, setQ] = useUrlFilter("q", { reset: ["page"] });
  return (
    <div className="grid gap-2">
      <MealSizesHead q={q} setQ={setQ} />
      <ListSkeleton />
    </div>
  );
}

function MealSizesPage() {
  const data = Route.useLoaderData();
  const canDiscount = Route.useRouteContext().shell.permissions.includes("discount:update");
  const [q, setQ] = useUrlFilter("q", { reset: ["page"] });
  const [editing, setEditing] = useState<MealSizeRow | null>(null);
  const needle = q.trim().toLowerCase();
  const paged = usePaged((data?.mealSizes ?? []).filter((m) => !needle || m.name.toLowerCase().includes(needle)));
  if (!data) return <DeniedState />;

  return (
    <div className="grid gap-2 pb-8">
      <MealSizesHead q={q} setQ={setQ} />
      <Panel>
        <ResourceTable
          label="Meal sizes"
          rows={paged.rows}
          offset={paged.offset}
          rowKey={(m) => m.id}
          empty={needle ? "No meal size matches that search." : "No meal sizes yet. Import the workbook to add them."}
          columns={[
            { header: "Meal size", kind: "name", cell: (m) => <span className="whitespace-normal">{m.name}</span> },
            { header: "GU per meal", secondary: true, cell: (m) => <span className="block min-w-64 whitespace-normal">{m.items.map((i) => `${i.label} ${i.gu}`).join(" · ")}</span> },
            { header: "kcal a day", numeric: true, secondary: true, cell: (m) => `${m.kcalMin} to ${m.kcalMax}` },
            { header: "Price a day", numeric: true, secondary: true, cell: (m) => aed(m.priceAed) },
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
      {editing ? <MealSizeDialog key={editing.id} size={editing} options={data} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function MealSizeDialog({ size, options, onClose }: { size: MealSizeRow; options: MealSizeOptions; onClose: () => void }) {
  const [price, setPrice] = useState(String(size.priceAed));
  const [active, setActive] = useState(size.active);
  const [items, setItems] = useState(() => size.items.map((i, key) => ({ key, category: i.category, mealTimeId: i.mealTimeId, gu: String(i.gu) })));
  const linked = options.categories.filter((c) => c.planKeys.includes(size.planKey));
  const unused = linked.filter((c) => !items.some((i) => i.category === c.key));
  const set = (key: number, patch: Partial<(typeof items)[number]>) => setItems((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const save = async () => {
    const refused = { ok: false as const, code: "invalid", message: "Give every item its own category from this plan and a meal time." };
    if (items.some((i) => !i.category || !i.mealTimeId)) return refused;
    const res = await updateMealSizeFn({ data: { id: size.id, priceAed: Number(price), active, items: items.map(({ category, mealTimeId, gu }) => ({ category, mealTimeId, gu: Number(gu) })) } });
    return !res.ok && res.code === "invalid" ? refused : res;
  };
  return (
    <FormDialog
      title={`Edit ${size.name}`}
      description={`As saved, a day with every meal time costs ${aed(size.fullDayAed)} after each time's price multiplier. Changing the items also changes the portions and calories shown, including on the public menu.`}
      run={save}
      success="Meal size saved"
      onClose={onClose}
    >
      <Field id="ms-price" label="Price, AED a day">
        <Input id="ms-price" type="number" inputMode="decimal" step="0.01" min="0.01" max={10000} required value={price} onChange={(e) => setPrice(e.target.value)} />
      </Field>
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
