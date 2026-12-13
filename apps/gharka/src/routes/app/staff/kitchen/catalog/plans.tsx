import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Pager } from "@foundry/ui/admin/pager";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Choice } from "../../../../../components/customers/forms";
import { Input } from "@foundry/ui/admin/input";
import { Textarea } from "@foundry/ui/admin/textarea";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { Field } from "../../../../../components/customers/forms";
import { LINK } from "../../../../../components/link-class";
import { FormDialog } from "../../../../../components/page/form-dialog";
import { Panel } from "@foundry/ui/admin/panel";
import { ListToolbar } from "../../../../../components/page/list-toolbar";
import { filterRows, listSearch, usePaged } from "../../../../../components/page/paging";
import { RowActions, StatusBadge } from "../../../../../components/page/row-actions";
import { catalogPlansFn, createPlanFn, setActiveFn, updatePlanFn } from "../../../../../lib/catalog/catalog.fns";
import type { StaffPlanRow } from "../../../../../lib/catalog/service";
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

const n = (v: number | null) => (v === null ? "—" : v.toLocaleString("en-US"));

function PlansPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const [editing, setEditing] = useState<StaffPlanRow | "new" | null>(null);
  const paged = usePaged(filterRows(data?.plans ?? [], search, (p) => [p.name, p.description], { status: (p, v) => p.active === (v === "active") }));
  if (!data) return <DeniedState />;
  return (
    <div className="grid gap-2 pb-8">
      <p className="px-4 text-sm text-muted-foreground">
        Daily targets for the Small / Medium / Large portions. Prices are set on{" "}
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
                <span>{p.name}</span>
                <span className="hidden max-w-md truncate text-xs font-normal text-muted-foreground sm:block">{p.description}</span>
              </span>
            ) },
            { header: "kcal S / M / L", numeric: true, secondary: true, cell: (p) => `${n(p.kcal.S)} / ${n(p.kcal.M)} / ${n(p.kcal.L)}` },
            { header: "Protein S / M / L", numeric: true, secondary: true, cell: (p) => `${n(p.protein.S)} / ${n(p.protein.M)} / ${n(p.protein.L)} g` },
            { header: "Status", cell: (p) => <StatusBadge active={p.active} /> },
            ...(data.canEdit
              ? [{ header: "Actions", numeric: true, cell: (p: StaffPlanRow) => <RowActions noun="plan" active={p.active} onEdit={() => setEditing(p)} setActive={(active) => setActiveFn({ data: { kind: "plan", id: p.id, active } })} /> }]
              : []),
          ]}
        />
      </Panel>
      <Pager page={paged.page} pages={paged.pages} />
      {editing ? <PlanDialog key={editing === "new" ? "new" : editing.id} plan={editing === "new" ? null : editing} plans={data.plans} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

const TIERS = [
  ["S", "Small"],
  ["M", "Medium"],
  ["L", "Large"],
] as const;

// `plan` is null for a new one.
function PlanDialog({ plan, plans, onClose }: { plan: StaffPlanRow | null; plans: StaffPlanRow[]; onClose: () => void }) {
  const [name, setName] = useState(plan?.name ?? "");
  const [description, setDescription] = useState(plan?.description ?? "");
  const [image, setImage] = useState(plan?.image ?? "");
  const [kcal, setKcal] = useState({ S: String(plan?.kcal.S ?? ""), M: String(plan?.kcal.M ?? ""), L: String(plan?.kcal.L ?? "") });
  const [protein, setProtein] = useState({ S: String(plan?.protein.S ?? ""), M: String(plan?.protein.M ?? ""), L: String(plan?.protein.L ?? "") });
  const [vegOnly, setVegOnly] = useState(false);
  const [copyFrom, setCopyFrom] = useState(plans.find((p) => p.active)?.id ?? "none");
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
          kcal: { S: Number(kcal.S), M: Number(kcal.M), L: Number(kcal.L) },
          protein: { S: grams(protein.S), M: grams(protein.M), L: grams(protein.L) },
        };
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
      <div className="grid grid-cols-3 gap-4">
        {TIERS.map(([t, label]) => (
          <Field key={t} id={`pln-kcal-${t}`} label={`${label} kcal`}>
            <Input id={`pln-kcal-${t}`} type="number" inputMode="numeric" min={1} step={1} required value={kcal[t]} onChange={(e) => setKcal({ ...kcal, [t]: e.target.value })} />
          </Field>
        ))}
        {TIERS.map(([t, label]) => (
          <Field key={t} id={`pln-protein-${t}`} label={`${label} protein, g`}>
            <Input id={`pln-protein-${t}`} type="number" inputMode="numeric" min={0} step={1} value={protein[t]} onChange={(e) => setProtein({ ...protein, [t]: e.target.value })} />
          </Field>
        ))}
      </div>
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
