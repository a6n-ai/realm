import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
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
import { toast } from "@foundry/ui/admin/toast";
import { PlusIcon } from "lucide-react";
import { planFillMessage } from "../../../../../components/kitchen/week-actions";
import { fillPlanWeekFn } from "../../../../../lib/menu/menu.fns";
import { useState } from "react";
import { Field } from "../../../../../components/customers/forms";
import { PlanBadge } from "../../../../../components/catalog/plan-badge";
import { ImageField } from "../../../../../components/files/image-field";
import { PLANS } from "../../../../../components/home/content";
import { PhotoPlate } from "../../../../../components/home/parts";
import { LINK } from "../../../../../components/link-class";
import { FormDialog } from "../../../../../components/page/form-dialog";
import { Panel } from "@foundry/ui/admin/panel";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { HowItWorks } from "../../../../../components/page/how-it-works";
import { ListToolbar } from "../../../../../components/page/list-toolbar";
import { filterRows, listSearch, usePaged } from "../../../../../components/page/paging";
import { RowActions, StatusBadge } from "../../../../../components/page/row-actions";
import { catalogPlansFn, createPlanFn, deletePlanFn, setActiveFn, updatePlanFn } from "../../../../../lib/catalog/catalog.fns";
import type { PlanSale } from "../../../../../lib/catalog/plan-sale";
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
      <PageLoading layout="list" className="px-4 pb-4" />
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
  const [needs, setNeeds] = useState<(StaffPlanRow & { sale: PlanSale }) | null>(null);
  const paged = usePaged(filterRows(data?.plans ?? [], search, (p) => [p.name, p.description], { status: (p, v) => (v === "active" ? p.active : p.sale.state === v) }));
  if (!data) return <DeniedState />;

  return (
    <div className="grid gap-2 pb-8">
      <HowItWorks>
        <ul>
          <li>A plan is a diet a customer can choose. Each plan picks the dish categories it uses, the meal times it allows and the portion sizes it offers.</li>
          <li>
            Prices are not set here. Each portion size a plan offers gets a price on{" "}
            <ConsoleLink to="/app/staff/kitchen/catalog/meal-sizes" className={LINK}>
              Meal sizes
            </ConsoleLink>
            .
          </li>
          <li>The badge text and colour show on the plan card in the plan builder. Calories come from the recipes.</li>
          <li>A plan is on sale once it has a portion size, a meal size with a price, dish categories and at least one dish. Action required lists what is still missing.</li>
        </ul>
      </HowItWorks>
      <ListToolbar placeholder="Search plans" facets={[{ key: "status", label: "Status", options: [{ value: "on_sale", label: "On sale" }, { value: "not_on_sale", label: "Not on sale" }, { value: "retired", label: "Retired" }] }]}>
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
            { header: "Status", cell: (p) => <SaleBadge state={p.sale.state} /> },
            {
              header: "Action required",
              secondary: true,
              cell: (p) =>
                p.sale.needs.length ? (
                  <button type="button" onClick={() => setNeeds(p)} className={`${LINK} text-xs`}>
                    {p.sale.needs.length === 1 ? "1 step to go" : `${p.sale.needs.length} steps to go`}
                  </button>
                ) : (
                  "—"
                ),
            },
            ...(data.canEdit
              ? [{ header: "This week's menu", cell: (p: StaffPlanRow) => (p.active ? <FillMenuButton planKey={p.key} /> : null) }]
              : []),
            ...(data.canEdit
              ? [{ header: "Actions", numeric: true, cell: (p: StaffPlanRow) => <RowActions noun="plan" active={p.active} onEdit={() => setEditing(p)} onDelete={() => setDeleting(p)} setActive={(active) => setActiveFn({ data: { kind: "plan", id: p.id, active } })} /> }]
              : []),
          ]}
        />
      </Panel>
      <Pager page={paged.page} pages={paged.pages} />
      {editing ? <PlanDialog key={editing === "new" ? "new" : editing.id} plan={editing === "new" ? null : editing} plans={data.plans} sizes={data.sizes} categories={data.categories} onClose={() => setEditing(null)} /> : null}
      {needs ? (
        <ResponsiveDialog open onOpenChange={(open) => !open && setNeeds(null)} title={`${needs.name}: ${needs.sale.state === "on_sale" ? "action required" : "needed for sale"}`} description={needs.sale.state === "on_sale" ? "The plan is on sale, without the meals below. Each one goes on sale once its step is done." : "Finish each step and the plan goes on sale."}>
          <ol className="grid gap-2 text-sm">
            {needs.sale.needs.map((n, i) => (
              <li key={n.text} className="flex gap-2.5 rounded-md border px-3 py-2">
                <span className="font-mono text-xs leading-5 text-muted-foreground">{i + 1}</span>
                <span className="grid gap-1">
                  {n.to === "plans" ? (
                    <span>{n.text}</span>
                  ) : (
                    <ConsoleLink to={`/app/staff/kitchen/catalog/${n.to}`} className={`${LINK} justify-self-start`}>
                      {n.text}
                    </ConsoleLink>
                  )}
                  <span className="text-xs text-muted-foreground">{n.how}</span>
                </span>
              </li>
            ))}
          </ol>
        </ResponsiveDialog>
      ) : null}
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

function SaleBadge({ state }: { state: PlanSale["state"] }) {
  if (state === "retired") return <StatusBadge active={false} />;
  if (state === "on_sale") return <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ok"><span aria-hidden className="size-1.5 rounded-full bg-ok" />On sale</span>;
  return <span className="inline-flex items-center gap-1.5 text-xs font-medium text-warn"><span aria-hidden className="size-1.5 rounded-full bg-warn" />Not on sale</span>;
}

// `plan` is null for a new one.
function PlanDialog({ plan, plans, sizes, categories, onClose }: { plan: StaffPlanRow | null; plans: StaffPlanRow[]; sizes: PortionSize[]; categories: CategoryRow[]; onClose: () => void }) {
  const [name, setName] = useState(plan?.name ?? "");
  const [description, setDescription] = useState(plan?.description ?? "");
  const [image, setImage] = useState(plan?.image ?? "");
  const ownPlate = PLANS.some((p) => p.id === plan?.key);
  // A switched-off size shows only while the plan ticks it, so it can be unticked.
  const [tagLabel, setTagLabel] = useState(plan?.tagLabel ?? "");
  const [tagColor, setTagColor] = useState<BadgeColor>(BADGE_COLORS.find((c) => c === plan?.tagColor) ?? "green");
  const options = sizes.filter((s) => s.active || plan?.sizes.some((t) => t.key === s.key));
  // A new plan starts with every size ticked.
  const [on, setOn] = useState(() => Object.fromEntries(options.map((s) => [s.key, plan ? plan.sizes.some((t) => t.key === s.key) : true])));
  const [vegOnly, setVegOnly] = useState(false);
  const [copyFrom, setCopyFrom] = useState(plans.find((p) => p.active)?.id ?? "none");
  // Null until touched: a new plan then follows the plan it copies.
  const [picked, setPicked] = useState<string[] | null>(null);
  const ticked = picked ?? (plan ?? plans.find((p) => p.id === copyFrom))?.categories ?? categories.map((c) => c.key);
  const categoryChoices = categories.filter((c) => c.active || plan?.categories.includes(c.key));
  // A new plan follows the plan it copies, and never starts with a switched-off time.
  return (
    <FormDialog
      title={plan ? `Edit ${plan.name}` : "New plan"}
      description={plan ? "Name, picture and badge show on the public plan builder. Plan text on the home page is fixed." : "It goes on sale once it has a meal size. The home and menu pages keep their four written plans."}
      run={() => {
        const fields = {
          name,
          description: description || undefined,
          image: image.trim(),
          tagLabel: tagLabel.trim(),
          tagColor,
          sizes: options.filter((s) => on[s.key]).map((s) => s.key),
          categoryKeys: categories.length ? ticked : undefined,
        };
        if (fields.categoryKeys && !fields.categoryKeys.length) return Promise.resolve({ ok: false as const, code: "invalid", message: "Tick at least one category." });
        if (!ownPlate && !fields.image) return Promise.resolve({ ok: false as const, code: "photo_required" });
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
      <Field id="pln-image" label={ownPlate ? "Photo (optional)" : "Photo"}>
        <ImageField
          id="pln-image"
          area="plans"
          value={image}
          onChange={setImage}
          minSide={600}
          hint="Food only, taken from above, no text or posters. At least 600 × 600. We put it on our brass plate."
          preview={(url) => (
            <div className="flex items-center gap-4">
              <PhotoPlate fill eager src={url} className="size-36" />
              <p className="text-xs text-muted-foreground">How customers will see it</p>
            </div>
          )}
        />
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
        <div role="group" aria-labelledby="pln-categories" className="grid gap-2">
          <span id="pln-categories" className="text-sm font-medium">Categories</span>
          <div className="flex flex-wrap gap-2">
            {categoryChoices.map((c) => {
              const picked = ticked.includes(c.key);
              return (
                <Button key={c.key} type="button" variant={picked ? "default" : "outline"} aria-pressed={picked} onClick={() => setPicked(picked ? ticked.filter((k) => k !== c.key) : [...ticked, c.key])}>
                  {`${picked ? "✓" : "+"} ${c.label}`}
                </Button>
              );
            })}
          </div>
        </div>
      ) : null}
      <div role="group" aria-labelledby="pln-sizes" className="grid gap-2">
        <span id="pln-sizes" className="text-sm font-medium">Portion sizes</span>
        <div className="flex flex-wrap gap-2">
          {options.map((s) => (
            <Button key={s.key} type="button" variant={on[s.key] ? "default" : "outline"} aria-pressed={Boolean(on[s.key])} onClick={() => setOn({ ...on, [s.key]: !on[s.key] })}>
              {`${on[s.key] ? "✓" : "+"} ${s.name}${s.active ? "" : " (switched off)"}`}
            </Button>
          ))}
        </div>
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

function FillMenuButton({ planKey }: { planKey: string }) {
  const [pending, setPending] = useState(false);
  async function fill() {
    setPending(true);
    try {
      const { ok, text } = planFillMessage(await fillPlanWeekFn({ data: { planKey } }));
      if (ok) toast.success(text);
      else toast.error(text);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setPending(false);
    }
  }
  return (
    <Button size="sm" variant="outline" disabled={pending} onClick={() => void fill()}>
      Fill dishes
    </Button>
  );
}
