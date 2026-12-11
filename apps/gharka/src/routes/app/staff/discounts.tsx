import { EmptyState } from "@foundry/console/empty-state";
import { DeniedState, ErrorState } from "@foundry/console/error-state";
import { FormError } from "@foundry/console/form-error";
import { ListSkeleton } from "@foundry/console/list-skeleton";
import { ResourceTable } from "@foundry/console/resource-table";
import { Button } from "@foundry/ui/button";
import { Checkbox } from "@foundry/ui/checkbox";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { toast } from "@foundry/ui/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { PlusIcon, TicketPercentIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Field } from "../../../components/customers/forms";
import { Panel } from "@foundry/console/panel";
import { RowActions, StatusBadge } from "../../../components/page/row-actions";
import { ResponsiveDialog } from "@foundry/console/responsive-dialog";
import { PageHeader } from "../../../components/shell/page-header";
import { saveDiscountFn, discountsFn } from "../../../lib/discounts/discounts.fns";
import { pctText } from "../../../lib/discounts/pricing";
import type { DiscountRow } from "../../../lib/discounts/service";
import { errorText } from "../../../lib/error-copy";

const CRUMBS = [{ label: "Catalog", to: "/app/staff/kitchen/catalog" }, { label: "Discounts" }];

export const Route = createFileRoute("/app/staff/discounts")({
  loader: () => discountsFn(),
  pendingComponent: () => (
    <>
      <PageHeader title="Discounts" crumbs={CRUMBS} />
      <ListSkeleton />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: DiscountsPage,
});

const DUPLICATE = "Another active discount already starts at that many days.";
const discountError = (err: unknown) => (err instanceof Error && err.message === "duplicate" ? DUPLICATE : errorText(err));
// The whole row goes back through the save, so a restore meets the duplicate days check.
const setActive = (d: DiscountRow, active: boolean) => saveDiscountFn({ data: { id: d.id, label: d.label, minDays: d.minDays, percent: d.pct / 100, active } });

function DiscountsPage() {
  const data = Route.useLoaderData();
  const [editing, setEditing] = useState<DiscountRow | "new" | null>(null);
  if (!data) return <DeniedState />;
  const add = data.canUpdate ? (
    <Button onClick={() => setEditing("new")}>
      <PlusIcon /> New discount
    </Button>
  ) : null;
  return (
    <>
      <PageHeader title="Discounts" crumbs={CRUMBS} actions={add} />
      <p className="px-4 pb-3 text-sm text-muted-foreground">
        A percent off plans bought for at least a number of delivery days. The best one an order reaches applies; they never add up. Changing a discount does not reprice existing orders.
      </p>
      <Panel>
        <ResourceTable
          label="Discounts"
          rows={data.rows}
          offset={0}
          rowKey={(d) => d.id}
          empty={<EmptyState icon={TicketPercentIcon} title="No discounts yet" description="Reward longer plans, e.g. 10% off 26 days or more." action={add} />}
          columns={[
            { header: "Name", kind: "name", cell: (d) => <span className="whitespace-normal">{d.label}</span> },
            { header: "From", numeric: true, secondary: true, cell: (d) => `${d.minDays} days` },
            { header: "Off", numeric: true, cell: (d) => pctText(d.pct) },
            { header: "Status", cell: (d) => <StatusBadge active={d.active} /> },
            ...(data.canUpdate
              ? [{ header: "Actions", cell: (d: DiscountRow) => <RowActions noun="discount" active={d.active} onEdit={() => setEditing(d)} setActive={(active) => setActive(d, active)} errorText={discountError} /> }]
              : []),
          ]}
        />
      </Panel>
      {editing ? <DiscountDialog discount={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function DiscountDialog({ discount, onClose }: { discount: DiscountRow | null; onClose: () => void }) {
  const router = useRouter();
  const [label, setLabel] = useState(discount?.label ?? "");
  const [minDays, setMinDays] = useState(String(discount?.minDays ?? 26));
  const [percent, setPercent] = useState(String(discount ? discount.pct / 100 : 10));
  const [active, setActive] = useState(discount?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await saveDiscountFn({ data: { id: discount?.id, label, minDays: Number(minDays), percent: Number(percent), active } });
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
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title={discount ? `Edit ${discount.label}` : "New discount"} description="Applies to new orders only.">
      <form onSubmit={submit} className="grid gap-4">
        <Field id="dsc-label" label="Name">
          <Input id="dsc-label" required maxLength={80} placeholder="Monthly plan" value={label} onChange={(e) => setLabel(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field id="dsc-days" label="From delivery days">
            <Input id="dsc-days" type="number" inputMode="numeric" min={2} max={312} required value={minDays} onChange={(e) => setMinDays(e.target.value)} />
          </Field>
          <Field id="dsc-pct" label="Percent off">
            <Input id="dsc-pct" type="number" inputMode="decimal" step="0.01" min="0.01" max="50" required value={percent} onChange={(e) => setPercent(e.target.value)} />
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
