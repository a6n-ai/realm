import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Pager } from "@foundry/ui/admin/pager";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { ConfirmDialog } from "@foundry/ui/admin/confirm-dialog";
import { confirmAction } from "@foundry/ui/admin/run-action";
import { Choice } from "../../../../../components/customers/forms";
import { Input } from "@foundry/ui/admin/input";
import { Textarea } from "@foundry/ui/admin/textarea";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { Field } from "../../../../../components/customers/forms";
import { PlanBadge } from "../../../../../components/catalog/plan-badge";
import { LINK } from "../../../../../components/link-class";
import { FormDialog } from "../../../../../components/page/form-dialog";
import { Panel } from "@foundry/ui/admin/panel";
import { ListToolbar } from "../../../../../components/page/list-toolbar";
import { filterRows, listSearch, usePaged } from "../../../../../components/page/paging";
import { RowActions, StatusBadge } from "../../../../../components/page/row-actions";
import { catalogPlansFn, createPlanFn, deletePlanFn, setActiveFn, updatePlanFn } from "../../../../../lib/catalog/catalog.fns";
import type { CategoryRow, StaffPlanRow } from "../../../../../lib/catalog/service";
import type { PortionSize } from "../../../../../lib/portion-sizes/service";
import { BADGE_COLORS, BADGE_TEXT_MAX, type BadgeColor } from "../../../../../lib/catalog/plan-badge";
import { errorText } from "../../../../../lib/error-copy";

export const Route = createFileRoute("/app/staff/kitchen/catalog/plans")({
  validateSearch: (s: Record<string, unknown>) => listSearch(s, "status"),
  loader: () => catalogPlansFn(),
  pendingComponent: () => (
    <div className="grid gap-2">
      <ListToolbar placeholder="Search plans" />
      <ListSkeleton />
    </div>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: PlansPage,
});

function PlansPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const router = useRouter();
  const [editing, setEditing] = useState<StaffPlanRow | "new" | null>(null);
  const [deleting, setDeleting] = useState<StaffPlanRow | null>(null);
  const paged = usePaged(filterRows(data?.plans ?? [], search, (p) => [p.name, p.description], { status: (p, v) => p.active === (v === "active") }));
  if (!data) return <DeniedState />;

  return (
    <div className="grid gap-2 pb-8">
      <p className="px-4 text-sm text-muted-foreground">
        Each plan's categories, portion sizes and daily targets. Prices are set on{" "}
        <ConsoleLink to="/app/staff/kitchen/catalog/meal-sizes" className={LINK}>
          Meal sizes
        </ConsoleLink>
        .
      </p>
      <ListToolbar placeholder="Search plans" facets={[{ key: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "retired", label: "Retired" }] }]}>
        {data.canEdit ? (
          <Button prefix={<PlusIcon />} onClick={() => setEditing("new")}>
            New plan
          </Button>
        ) : null}
      </ListToolbar>
      <Panel>
        <ResourceTable
          label="Plans"
          rows={paged.rows}
          offset={paged.offset}
          rowKey={(p) => p.id}
          empty={data.plans.length ? "No plan matches that search." : "No plans yet."}
          columns={[
            { header: "Plan", kind: "name", cell: (p) => (
              <span className="grid whitespace-normal">
                <span className="flex flex-wrap items-center gap-2">
                  {p.name}
                  <PlanBadge plan={p} />
                </span>
                <span className="hidden max-w-md truncate text-xs font-normal text-muted-foreground sm:block">{p.description}</span>
              </span>
            ) },
            { header: "Sizes", secondary: true, cell: (p) => p.sizes.map((s) => s.name).join(", ") || "—" },
            { header: "Status", cell: (p) => <StatusBadge active={p.active} /> },
            ...(data.canEdit
              ? [{ header: "Actions", numeric: true, cell: (p: StaffPlanRow) => <RowActions noun="plan" active={p.active} onEdit={() => setEditing(p)} onDelete={() => setDeleting(p)} setActive={(active) => setActiveFn({ data: { kind: "plan", id: p.id, active } })} /> }]
              : []),
          ]}
        />
      </Panel>
      <Pager page={paged.page} pages={paged.pages} />
      {editing ? <PlanDialog key={editing === "new" ? "new" : editing.id} plan={editing === "new" ? null : editing} plans={data.plans} sizes={data.sizes} categories={data.categories} onClose={() => setEditing(null)} /> : null}
      {deleting ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setDeleting(null)}
          title={`Delete ${deleting.name}?`}
          description="Its dish links and recipes are deleted too. A plan with meal sizes or orders cannot be deleted, only retired."
          confirmLabel="Delete plan"
          onConfirm={() => confirmAction(() => deletePlanFn({ data: { id: deleting.id } }), "Plan deleted", () => router.invalidate(), errorText)}
        />
      ) : null}
    </div>
  );
}

// `plan` is null for a new one.
function PlanDialog({ plan, plans, sizes, categories, onClose }: { plan: StaffPlanRow | null; plans: StaffPlanRow[]; sizes: PortionSize[]; categories: CategoryRow[]; onClose: () => void }) {
  const [name, setName] = useState(plan?.name ?? "");
  const [description, setDescription] = useState(plan?.description ?? "");
  const [image, setImage] = useState(plan?.image ?? "");
  // A switched-off size shows only while the plan ticks it, so it can be unticked.
  const [tagLabel, setTagLabel] = useState(plan?.tagLabel ?? "");
  const [tagColor, setTagColor] = useState<BadgeColor>(BADGE_COLORS.find((c) => c === plan?.tagColor) ?? "green");
  const options = sizes.filter((s) => s.active || plan?.sizes.some((t) => t.key === s.key));
  const [targets, setTargets] = useState(() =>
    Object.fromEntries(
      options.map((s) => {
        const saved = plan?.sizes.find((t) => t.key === s.key);
        // A new plan starts with every size ticked.
        return [s.key, { on: plan ? Boolean(saved) : true, kcal: String(saved?.kcal ?? ""), protein: String(saved?.protein ?? "") }];
      }),
    ),
  );
  const set = (key: string, patch: Partial<(typeof targets)[string]>) => setTargets({ ...targets, [key]: { ...targets[key], ...patch } });
  const [vegOnly, setVegOnly] = useState(false);
  const [copyFrom, setCopyFrom] = useState(plans.find((p) => p.active)?.id ?? "none");
  // Null until touched: a new plan then follows the plan it copies.
  const [picked, setPicked] = useState<string[] | null>(null);
  const ticked = picked ?? (plan ?? plans.find((p) => p.id === copyFrom))?.categories ?? categories.map((c) => c.key);
  const categoryChoices = categories.filter((c) => c.active || plan?.categories.includes(c.key));
  // An empty protein box is "not set", never 0.
  const grams = (v: string) => (v === "" ? null : Number(v));
  return (
    <FormDialog
      title={plan ? `Edit ${plan.name}` : "New plan"}
      description={plan ? "Name, picture and calories show on the public plan builder. Plan text on the home page is fixed." : "It goes on sale once it has a meal size. The home and menu pages keep their four written plans."}
      run={() => {
        const fields = {
          name,
          description: description || undefined,
          image: image.trim(),
          tagLabel: tagLabel.trim(),
          tagColor,
          sizes: options.filter((s) => targets[s.key].on).map((s) => ({ key: s.key, kcal: Number(targets[s.key].kcal), protein: grams(targets[s.key].protein) })),
          categoryKeys: categories.length ? ticked : undefined,
        };
        if (fields.categoryKeys && !fields.categoryKeys.length) return Promise.resolve({ ok: false as const, code: "invalid", message: "Tick at least one category." });
        if (!fields.sizes.length) return Promise.resolve({ ok: false as const, code: "invalid", message: "Tick at least one size." });
        return plan ? updatePlanFn({ data: { id: plan.id, ...fields } }) : createPlanFn({ data: { ...fields, vegOnly, copyFromPlanId: copyFrom === "none" ? undefined : copyFrom } });
      }}
      success={plan ? "Plan saved" : "Plan added"}
      onClose={onClose}
    >
      <Field id="pln-name" label="Name">
        <Input id="pln-name" required maxLength={64} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field id="pln-description" label="Description (optional)">
        <Textarea id="pln-description" rows={3} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <Field id="pln-image" label="Picture link (optional, https)">
        <Input id="pln-image" type="url" inputMode="url" maxLength={2000} placeholder="https://" value={image} onChange={(e) => setImage(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field id="pln-badge" label="Badge text (optional)">
          <Input id="pln-badge" maxLength={BADGE_TEXT_MAX} placeholder="Most popular" value={tagLabel} onChange={(e) => setTagLabel(e.target.value)} />
        </Field>
        <Field id="pln-badge-color" label="Badge colour">
          <Choice id="pln-badge-color" placeholder="Pick one" value={tagColor} onChange={setTagColor} options={BADGE_COLORS.map((c) => ({ value: c, label: c[0].toUpperCase() + c.slice(1) }))} />
        </Field>
      </div>
      {tagLabel.trim() ? <PlanBadge plan={{ tagLabel: tagLabel.trim(), tagColor }} /> : null}
      {categoryChoices.length ? (
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Categories</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {categoryChoices.map((c) => (
              <label key={c.key} className="flex items-center gap-2 text-sm">
                <Checkbox checked={ticked.includes(c.key)} onCheckedChange={(v) => setPicked(v === true ? [...ticked, c.key] : ticked.filter((k) => k !== c.key))} />
                {c.label}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <fieldset className="grid gap-3">
        <legend className="mb-2 text-sm font-medium">Portion sizes</legend>
        {options.map((s) => (
          <div key={s.key} className="grid gap-2">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={targets[s.key].on} onCheckedChange={(v) => set(s.key, { on: v === true })} />
              {s.name}
              {s.active ? null : <span className="text-muted-foreground">(switched off)</span>}
            </label>
            {targets[s.key].on ? (
              <div className="grid grid-cols-2 gap-4">
                <Field id={`pln-kcal-${s.key}`} label={`${s.name} kcal`}>
                  <Input id={`pln-kcal-${s.key}`} type="number" inputMode="numeric" min={1} step={1} required value={targets[s.key].kcal} onChange={(e) => set(s.key, { kcal: e.target.value })} />
                </Field>
                <Field id={`pln-protein-${s.key}`} label={`${s.name} protein, g`}>
                  <Input id={`pln-protein-${s.key}`} type="number" inputMode="numeric" min={0} step={1} value={targets[s.key].protein} onChange={(e) => set(s.key, { protein: e.target.value })} />
                </Field>
              </div>
            ) : null}
          </div>
        ))}
      </fieldset>
      {plan ? null : (
        <>
          <Field id="pln-copy" label="Start with the dishes and recipes of">
            <Choice id="pln-copy" placeholder="Pick a plan" value={copyFrom} onChange={setCopyFrom} options={[...plans.map((p) => ({ value: p.id, label: p.name })), { value: "none", label: "No dishes yet" }]} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={vegOnly} onCheckedChange={(v) => setVegOnly(v === true)} />
            Vegetarian only
          </label>
        </>
      )}
    </FormDialog>
  );
}
