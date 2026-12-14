import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { FormError } from "@foundry/ui/admin/form-error";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Pager } from "@foundry/ui/admin/pager";
import { SearchTabs } from "@foundry/ui/admin/search-tabs";
import { SettingsCard } from "@foundry/ui/admin/settings-card";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Menu, MenuButton, MenuContainer, MenuItem } from "@foundry/ui/admin/menu";
import { Input } from "@foundry/ui/admin/input";
import { Label } from "@foundry/ui/admin/label";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { PlusIcon, TicketPercentIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Field } from "../../../../../components/customers/forms";
import { Panel } from "@foundry/ui/admin/panel";
import { ListToolbar } from "../../../../../components/page/list-toolbar";
import { filterRows, listSearch, usePaged } from "../../../../../components/page/paging";
import { RowActions, StatusBadge } from "../../../../../components/page/row-actions";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { PageHeader } from "../../../../../components/shell/page-header";
import { Choice } from "../../../../../components/customers/forms";
import { discountsFn, saveCapFn, saveDiscountFn } from "../../../../../lib/discounts/discounts.fns";
import { pctText } from "../../../../../lib/discounts/pricing";
import { DISCOUNT_KINDS, type DiscountKind } from "../../../../../lib/discounts/schemas";
import type { DiscountRow } from "../../../../../lib/discounts/service";
import { errorText } from "../../../../../lib/error-copy";
import { formatAed, formatDay, fromIso } from "../../../../../lib/plan-builder";

const CRUMBS = [{ label: "Catalog", to: "/app/staff/kitchen/catalog" }, { label: "Discounts" }];

const kindOf = (v: unknown) => DISCOUNT_KINDS.find((k) => k === v);

export const Route = createFileRoute("/app/staff/kitchen/catalog/discounts")({
  // `add` opens the form for that type, so a meal size row can link straight to it.
  validateSearch: (s: Record<string, unknown>) => ({
    ...listSearch(s, "status"),
    type: kindOf(s.type),
    add: kindOf(s.add),
    target: typeof s.target === "string" ? s.target : undefined,
  }),
  loader: () => discountsFn(),
  pendingComponent: () => (
    <>
      <PageHeader title="Discounts" crumbs={CRUMBS} />
      <DiscountsHead />
      <ListToolbar placeholder="Search discounts" />
      <ListSkeleton />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: DiscountsPage,
});

const KINDS: Record<DiscountKind, { label: string; anyTarget: string }> = {
  delivery: { label: "Delivery frequency", anyTarget: "Every frequency" },
  duration: { label: "Plan length", anyTarget: "" },
  meal_size: { label: "Meal size", anyTarget: "Every meal size" },
};
const DUPLICATE = "Another active discount already covers that.";
const discountError = (err: unknown) => (err instanceof Error && err.message === "duplicate" ? DUPLICATE : errorText(err));
const day = (iso: string) => formatDay(fromIso(iso));
const offText = (d: DiscountRow) => (d.amount ? `${formatAed(d.amount / 100)} a day` : pctText(d.pct));
const datesText = (d: DiscountRow) =>
  d.startsOn && d.endsOn ? `${day(d.startsOn)} – ${day(d.endsOn)}` : d.startsOn ? `From ${day(d.startsOn)}` : d.endsOn ? `Until ${day(d.endsOn)}` : "Always";
const toInput = (d: DiscountRow, active: boolean) => ({
  id: d.id,
  kind: d.kind,
  targetId: d.targetId ?? undefined,
  label: d.label,
  minDays: d.kind === "duration" ? d.minDays : undefined,
  percent: d.amount ? undefined : d.pct / 100,
  amountAed: d.amount ? d.amount / 100 : undefined,
  startsOn: d.startsOn ?? undefined,
  endsOn: d.endsOn ?? undefined,
  active,
});

type Data = NonNullable<ReturnType<typeof Route.useLoaderData>>;
type Editing = { kind: DiscountKind; discount?: DiscountRow; targetId?: string };

function DiscountsHead() {
  return <SearchTabs param="type" reset={["page", "q", "status"]} tabs={[{ value: "all", label: "All" }, ...DISCOUNT_KINDS.map((k) => ({ value: k, label: KINDS[k].label }))]} />;
}

function DiscountsPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const { type, add, target } = search;
  const navigate = Route.useNavigate();
  const [editing, setEditing] = useState<Editing | null>(add ? { kind: add, targetId: target } : null);
  const appliesTo = (d: DiscountRow) => {
    if (d.kind === "duration") return `${d.minDays} days or more`;
    const list = d.kind === "delivery" ? data?.frequencies : data?.mealSizes;
    return d.targetId ? (list?.find((t) => t.id === d.targetId)?.name ?? "Removed") : KINDS[d.kind].anyTarget;
  };
  const ofType = (data?.rows ?? []).filter((d) => !type || d.kind === type);
  const paged = usePaged(filterRows(ofType, search, (d) => [d.label, appliesTo(d)], { status: (d, v) => d.active === (v === "active") }));
  if (!data) return <DeniedState />;
  const close = () => {
    setEditing(null);
    if (add) void navigate({ search: (prev) => ({ ...prev, add: undefined, target: undefined }), replace: true });
  };
  const addButton = data.canUpdate ? (
    <MenuContainer>
      <MenuButton prefix={<PlusIcon />}>Add discount</MenuButton>
      <Menu align="end">
        {DISCOUNT_KINDS.map((kind) => (
          <MenuItem key={kind} onClick={() => setEditing({ kind })}>
            {KINDS[kind].label}
          </MenuItem>
        ))}
      </Menu>
    </MenuContainer>
  ) : null;
  return (
    <>
      <PageHeader title="Discounts" crumbs={CRUMBS} actions={addButton} />
      <div className="grid gap-4 pb-8">
        <p className="px-4 text-sm text-muted-foreground">
          The best discount of each type applies and the types add up, up to the cap. Changing one does not reprice existing orders.
        </p>
        <CapCard cap={data.cap} canUpdate={data.canUpdate} />
        <div>
          <DiscountsHead />
          <ListToolbar placeholder="Search discounts" facets={[{ key: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "retired", label: "Retired" }] }]} />
          <Panel>
            <ResourceTable
              label="Discounts"
              rows={paged.rows}
              offset={paged.offset}
              rowKey={(d) => d.id}
              rowLabel={(d) => d.label}
              empty={ofType.length ? "No discount matches that search." : <EmptyState icon={TicketPercentIcon} title="No discounts yet" description="Reward longer plans, e.g. 10% off 26 days or more." action={addButton} />}
              columns={[
                { header: "Name", kind: "name", cell: (d) => <span className="whitespace-normal">{d.label}</span> },
                { header: "Type", secondary: true, cell: (d) => KINDS[d.kind].label },
                { header: "Applies to", secondary: true, cell: (d) => <span className="whitespace-normal">{appliesTo(d)}</span> },
                { header: "Off", numeric: true, cell: offText },
                { header: "When", secondary: true, cell: datesText },
                { header: "Status", cell: (d) => <StatusBadge active={d.active} /> },
                ...(data.canUpdate
                  ? [{ header: "Actions", numeric: true, cell: (d: DiscountRow) => <RowActions noun="discount" active={d.active} onEdit={() => setEditing({ kind: d.kind, discount: d })} setActive={(active) => saveDiscountFn({ data: toInput(d, active) })} errorText={discountError} /> }]
                  : []),
              ]}
            />
          </Panel>
          <Pager page={paged.page} pages={paged.pages} />
        </div>
      </div>
      {editing ? <DiscountDialog {...editing} data={data} onClose={close} /> : null}
    </>
  );
}

function CapCard({ cap, canUpdate }: { cap: number | null; canUpdate: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(cap === null ? "" : String(cap / 100));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      await saveCapFn({ data: { maxPercent: value === "" ? null : Number(value) } });
      toast.success("Discount cap saved");
      await router.invalidate();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={save} className="px-4">
      <SettingsCard
        title="Discount cap"
        description="The most all discounts together can take off an order. Leave empty for no cap."
        footer={<FormError error={error} />}
        action={canUpdate ? <Button type="submit" disabled={pending}>Save</Button> : undefined}
      >
        <Input aria-label="Cap, percent" type="number" inputMode="decimal" step="0.01" min="1" max="100" placeholder="No cap" disabled={!canUpdate} value={value} onChange={(e) => setValue(e.target.value)} className="max-w-40" />
      </SettingsCard>
    </form>
  );
}

function DiscountDialog({ kind, discount, targetId, data, onClose }: Editing & { data: Data; onClose: () => void }) {
  const router = useRouter();
  const [label, setLabel] = useState(discount?.label ?? "");
  const [target, setTarget] = useState(discount?.targetId ?? targetId ?? "any");
  const [minDays, setMinDays] = useState(String(discount?.minDays || 26));
  const [unit, setUnit] = useState<"percent" | "aed">(discount?.amount ? "aed" : "percent");
  const [value, setValue] = useState(String(discount ? (discount.amount || discount.pct) / 100 : 10));
  const [startsOn, setStartsOn] = useState(discount?.startsOn ?? "");
  const [endsOn, setEndsOn] = useState(discount?.endsOn ?? "");
  const [active, setActive] = useState(discount?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const targets: { id: string; name: string }[] = kind === "delivery" ? data.frequencies : data.mealSizes;
  const money = kind === "meal_size" && unit === "aed";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await saveDiscountFn({
        data: {
          id: discount?.id,
          kind,
          targetId: kind === "duration" || target === "any" ? undefined : target,
          label,
          minDays: kind === "duration" ? Number(minDays) : undefined,
          percent: money ? undefined : Number(value),
          amountAed: money ? Number(value) : undefined,
          startsOn: startsOn || undefined,
          endsOn: endsOn || undefined,
          active,
        },
      });
      if (!res.ok) return setError(discountError(new Error(res.code)));
      toast.success(discount ? "Discount saved" : "Discount added");
      await router.invalidate();
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title={discount ? `Edit ${discount.label}` : `New ${KINDS[kind].label.toLowerCase()} discount`} description="Applies to new orders only.">
      <form onSubmit={submit} className="grid gap-4">
        <Field id="dsc-label" label="Name">
          <Input id="dsc-label" required maxLength={80} placeholder="Monthly plan" value={label} onChange={(e) => setLabel(e.target.value)} />
        </Field>
        {kind === "duration" ? (
          <Field id="dsc-days" label="From delivery days">
            <Input id="dsc-days" type="number" inputMode="numeric" min={2} max={312} required value={minDays} onChange={(e) => setMinDays(e.target.value)} />
          </Field>
        ) : (
          <Field id="dsc-target" label={KINDS[kind].label}>
            <Choice id="dsc-target" value={target} onChange={setTarget} placeholder={KINDS[kind].anyTarget} options={[{ value: "any", label: KINDS[kind].anyTarget }, ...targets.map((t) => ({ value: t.id, label: t.name }))]} />
          </Field>
        )}
        <div className="grid grid-cols-2 gap-4">
          {kind === "meal_size" ? (
            <Field id="dsc-unit" label="Take off">
              <Choice id="dsc-unit" value={unit} onChange={setUnit} placeholder="Percent" options={[{ value: "percent", label: "Percent" }, { value: "aed", label: "AED a day" }]} />
            </Field>
          ) : null}
          <Field id="dsc-value" label={money ? "AED off each day" : "Percent off"}>
            <Input id="dsc-value" type="number" inputMode="decimal" step="0.01" min="0.01" max={money ? 1000 : 50} required value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field id="dsc-from" label="Starts (optional)">
            <Input id="dsc-from" type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
          </Field>
          <Field id="dsc-until" label="Ends (optional)">
            <Input id="dsc-until" type="date" min={startsOn || undefined} value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
          </Field>
        </div>
        <Label className="flex items-center gap-2 text-sm font-normal">
          <Checkbox checked={active} onCheckedChange={(v) => setActive(v === true)} /> Active
        </Label>
        <FormError error={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {discount ? "Save" : "Add discount"}
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
}
