import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { FormError } from "@foundry/ui/admin/form-error";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Pager } from "@foundry/ui/admin/pager";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Input } from "@foundry/ui/admin/input";
import { Label } from "@foundry/ui/admin/label";
import { Panel } from "@foundry/ui/admin/panel";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { PlusIcon, TicketIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Choice, Field } from "../../../../../components/customers/forms";
import { HowItWorks } from "../../../../../components/page/how-it-works";
import { ListToolbar } from "../../../../../components/page/list-toolbar";
import { filterRows, listSearch, usePaged } from "../../../../../components/page/paging";
import { RowActions, StatusBadge } from "../../../../../components/page/row-actions";
import { PageHeader } from "../../../../../components/shell/page-header";
import { couponsFn, saveCouponFn } from "../../../../../lib/coupons/coupons.fns";
import type { CouponListRow } from "../../../../../lib/coupons/service";
import { pctText } from "../../../../../lib/discounts/pricing";
import { errorText } from "../../../../../lib/error-copy";
import { formatAed, formatDay, fromIso } from "../../../../../lib/plan-builder";

const CRUMBS = [{ label: "Catalog", to: "/app/staff/kitchen/catalog" }, { label: "Coupons" }];

export const Route = createFileRoute("/app/staff/kitchen/catalog/coupons")({
  validateSearch: (s: Record<string, unknown>) => listSearch(s, "status", "type", "sort"),
  loader: () => couponsFn(),
  pendingComponent: () => (
    <>
      <PageHeader title="Coupons" crumbs={CRUMBS} />
      <ListToolbar placeholder="Search coupons" />
      <PageLoading layout="list" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: CouponsPage,
});

const SORT_OPTIONS = [
  { value: "code", label: "Code, A to Z" },
  { value: "used", label: "Most used" },
  { value: "ends", label: "Ending soonest" },
];
const sortRows = (rows: CouponListRow[], sort: string | undefined) => {
  if (sort === "used") return [...rows].sort((a, b) => b.used - a.used || a.code.localeCompare(b.code));
  // No end date goes last.
  if (sort === "ends") return [...rows].sort((a, b) => (a.endsOn ?? "9999").localeCompare(b.endsOn ?? "9999") || a.code.localeCompare(b.code));
  return rows;
};

const day = (iso: string) => formatDay(fromIso(iso));
const offText = (c: CouponListRow) => (c.amount !== null ? formatAed(c.amount / 100) : pctText(c.pct ?? 0));
const datesText = (c: CouponListRow) => (c.startsOn && c.endsOn ? `${day(c.startsOn)} – ${day(c.endsOn)}` : c.startsOn ? `From ${day(c.startsOn)}` : c.endsOn ? `Until ${day(c.endsOn)}` : "Always");
const usedText = (c: CouponListRow) => (c.maxUses === null ? String(c.used) : `${c.used} of ${c.maxUses}`);
const limitsText = (c: CouponListRow) =>
  [c.minOrder ? `Over ${formatAed(c.minOrder / 100)}` : null, c.perCustomer ? `${c.perCustomer} each` : null, c.firstOrderOnly ? "First order" : null].filter(Boolean).join(" · ") || "None";
const toInput = (c: CouponListRow, active: boolean) => ({
  id: c.id,
  code: c.code,
  percent: c.pct === null ? undefined : c.pct / 100,
  amountAed: c.amount === null ? undefined : c.amount / 100,
  minOrderAed: c.minOrder / 100,
  startsOn: c.startsOn ?? undefined,
  endsOn: c.endsOn ?? undefined,
  maxUses: c.maxUses ?? undefined,
  perCustomer: c.perCustomer ?? undefined,
  firstOrderOnly: c.firstOrderOnly,
  active,
});
const DUPLICATE = "Another coupon already has that code.";
const couponError = (err: unknown) => (err instanceof Error && err.message === "duplicate" ? DUPLICATE : errorText(err));

type Editing = { coupon?: CouponListRow };

function CouponsPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const [editing, setEditing] = useState<Editing | null>(null);
  const ofType = (data?.rows ?? []).filter((c) => !search.type || (search.type === "percent") === (c.pct !== null));
  const paged = usePaged(sortRows(filterRows(ofType, search, (c) => [c.code], { status: (c, v) => c.active === (v === "active") }), search.sort));
  if (!data) return <DeniedState />;
  const addButton = data.canUpdate ? (
    <Button prefix={<PlusIcon />} onClick={() => setEditing({})}>
      Add coupon
    </Button>
  ) : null;
  return (
    <>
      <PageHeader title="Coupons" crumbs={CRUMBS} actions={addButton} />
      <div className="grid gap-4 pb-8">
        <HowItWorks>
          <ul>
            <li>A coupon is a code a customer types on the last step of ordering. It takes a percent, or an amount, off the order.</li>
            <li>It comes off after the automatic discounts, and the two together never pass the discount cap on the Discounts page. Coins come off after the coupon.</li>
            <li>The least order is judged after the automatic discounts. Leave a limit empty for none. Dates are in the kitchen time zone.</li>
            <li>A use is counted when the order is placed, and given back when an unpaid order is cancelled. Retire a coupon to stop new uses; orders already made keep it.</li>
          </ul>
        </HowItWorks>
        <div>
          <ListToolbar
            placeholder="Search coupons"
            facets={[
              { key: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "retired", label: "Retired" }] },
              { key: "type", label: "Type", options: [{ value: "percent", label: "Percent" }, { value: "amount", label: "Amount" }] },
              { key: "sort", label: "Sort", options: SORT_OPTIONS },
            ]}
          />
          <Panel>
            <ResourceTable
              label="Coupons"
              rows={paged.rows}
              offset={paged.offset}
              rowKey={(c) => c.id}
              rowLabel={(c) => c.code}
              empty={ofType.length ? "No coupon matches that search." : <EmptyState icon={TicketIcon} title="No coupons yet" description="Give customers a code, e.g. WELCOME10 for 10% off." />}
              columns={[
                { header: "Code", kind: "name", cell: (c) => <span className="font-mono">{c.code}</span> },
                { header: "Off", numeric: true, cell: offText },
                { header: "Used", numeric: true, cell: usedText },
                { header: "Limits", secondary: true, cell: (c) => <span className="whitespace-normal">{limitsText(c)}</span> },
                { header: "When", secondary: true, cell: datesText },
                { header: "Status", cell: (c) => <StatusBadge active={c.active} /> },
                ...(data.canUpdate
                  ? [{ header: "Actions", numeric: true, cell: (c: CouponListRow) => <RowActions noun="coupon" active={c.active} onEdit={() => setEditing({ coupon: c })} setActive={(active) => saveCouponFn({ data: toInput(c, active) })} errorText={couponError} /> }]
                  : []),
              ]}
            />
          </Panel>
          <Pager page={paged.page} pages={paged.pages} />
        </div>
      </div>
      {editing ? <CouponDialog coupon={editing.coupon} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function CouponDialog({ coupon, onClose }: { coupon?: CouponListRow; onClose: () => void }) {
  const router = useRouter();
  const [code, setCode] = useState(coupon?.code ?? "");
  const [unit, setUnit] = useState<"percent" | "aed">(coupon?.amount != null ? "aed" : "percent");
  const [value, setValue] = useState(coupon ? String((coupon.amount ?? coupon.pct ?? 0) / 100) : "10");
  const [minOrder, setMinOrder] = useState(coupon?.minOrder ? String(coupon.minOrder / 100) : "");
  const [startsOn, setStartsOn] = useState(coupon?.startsOn ?? "");
  const [endsOn, setEndsOn] = useState(coupon?.endsOn ?? "");
  const [maxUses, setMaxUses] = useState(coupon?.maxUses ? String(coupon.maxUses) : "");
  const [perCustomer, setPerCustomer] = useState(coupon?.perCustomer ? String(coupon.perCustomer) : "");
  const [first, setFirst] = useState(coupon?.firstOrderOnly ?? false);
  const [active, setActive] = useState(coupon?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const money = unit === "aed";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await saveCouponFn({
        data: {
          id: coupon?.id,
          code,
          percent: money ? undefined : Number(value),
          amountAed: money ? Number(value) : undefined,
          minOrderAed: minOrder ? Number(minOrder) : 0,
          startsOn: startsOn || undefined,
          endsOn: endsOn || undefined,
          maxUses: maxUses ? Number(maxUses) : undefined,
          perCustomer: perCustomer ? Number(perCustomer) : undefined,
          firstOrderOnly: first,
          active,
        },
      });
      if (!res.ok) return setError(couponError(new Error(res.code)));
      toast.success(coupon ? "Coupon saved" : "Coupon added");
      await router.invalidate();
      onClose();
    } catch (err) {
      setError(couponError(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title={coupon ? `Edit ${coupon.code}` : "New coupon"} description="Applies to new orders only.">
      <form onSubmit={submit} className="grid gap-4">
        <Field id="cpn-code" label="Code">
          <Input id="cpn-code" required maxLength={40} placeholder="WELCOME10" autoCapitalize="characters" className="font-mono uppercase" value={code} onChange={(e) => setCode(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field id="cpn-unit" label="Take off">
            <Choice id="cpn-unit" value={unit} onChange={setUnit} placeholder="Percent" options={[{ value: "percent", label: "Percent" }, { value: "aed", label: "AED" }]} />
          </Field>
          <Field id="cpn-value" label={money ? "AED off" : "Percent off"}>
            <Input id="cpn-value" type="number" inputMode="decimal" step="0.01" min="0.01" max={money ? 100000 : 100} required value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
        </div>
        <Field id="cpn-min" label="Least order, AED (optional)">
          <Input id="cpn-min" type="number" inputMode="decimal" step="0.01" min="0" placeholder="No least" value={minOrder} onChange={(e) => setMinOrder(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field id="cpn-from" label="Starts (optional)">
            <Input id="cpn-from" type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
          </Field>
          <Field id="cpn-until" label="Ends (optional)">
            <Input id="cpn-until" type="date" min={startsOn || undefined} value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field id="cpn-max" label="Total uses (optional)">
            <Input id="cpn-max" type="number" inputMode="numeric" step={1} min={1} placeholder="No limit" value={maxUses} onChange={(e) => setMaxUses(e.target.value)} />
          </Field>
          <Field id="cpn-each" label="Uses per customer (optional)">
            <Input id="cpn-each" type="number" inputMode="numeric" step={1} min={1} placeholder="No limit" value={perCustomer} onChange={(e) => setPerCustomer(e.target.value)} />
          </Field>
        </div>
        <Label className="flex items-center gap-2 text-sm font-normal">
          <Checkbox checked={first} onCheckedChange={(v) => setFirst(v === true)} /> First order only
        </Label>
        <Label className="flex items-center gap-2 text-sm font-normal">
          <Checkbox checked={active} onCheckedChange={(v) => setActive(v === true)} /> Active
        </Label>
        <FormError error={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {coupon ? "Save" : "Add coupon"}
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
}
