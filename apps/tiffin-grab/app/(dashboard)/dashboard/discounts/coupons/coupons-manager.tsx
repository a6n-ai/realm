"use client";

import { unwrapAction } from "@/lib/actions/unwrap";
import { useAppCurrency, useFormatMoney } from "@/components/app-currency";
import { currencySymbol } from "@/lib/format/currency";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "@foundry/ui/toast";
import { PencilIcon, PlusIcon, RotateCcwIcon, TicketPercentIcon, XIcon } from "lucide-react";
import type { CouponConfig, CouponKind } from "@/db/schema/coupons";
import { DataTable, RowActionTooltipButton, SectionCard, type Column, type FacetDef, type StatItem } from "@/components/ds";
import { DiscountStats, DiscountStatsSkeleton } from "../discount-stats";
import { useTimezone } from "@foundry/design-system/timezone-provider";
import { ListSearchFilters } from "@/components/filters/reui-facet-filters";
import type { SortState } from "@foundry/design-system/list-sort";
import type { CouponSortColumn } from "./page";
import { Button } from "@foundry/ui/button";
import { Badge } from "@foundry/ui/badge";
import { Skeleton } from "@foundry/ui/skeleton";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@foundry/ui/select";
import { TableCell } from "@foundry/ui/table";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@foundry/ui/dialog";
import { Multiselect, NumberField, ToggleRow, numOrNull } from "@/components/dashboard/form-controls";
import { fromLocalInput, toLocalInput, tzLabel } from "@/lib/dates/local-input";
import { CREATABLE_KINDS, KIND_LABELS } from "@/lib/coupons/kind-labels";
import { formatWindow, pct } from "../controls";
import { saveCoupon, setCouponActive } from "../actions";
import { GroupPicker, type PickedGroup } from "../../customer-groups/group-picker";
import { DateTimeInput } from "@/components/dashboard/date-fields";
import { TableRowsSkeleton } from "@/components/dashboard/table-rows-skeleton";

type CouponRow = {
  publicId: string;
  code: string;
  kind: CouponKind;
  name: string;
  description: string | null;
  valuePct: string | null;
  valueAmount: string | null;
  minSubtotal: string | null;
  maxRedemptions: number | null;
  maxPerUser: number | null;
  redemptionCount: number;
  stackable: boolean;
  autoApply: boolean;
  visible: boolean;
  planTypes: string[];
  allowedPaymentMethods: string[];
  startsAt: number | null;
  expiresAt: number | null;
  active: boolean;
  config: CouponConfig | null;
  customerGroupPublicId: string | null;
  groupName: string | null;
};

type Draft = {
  publicId: string | null;
  code: string;
  kind: CouponKind;
  name: string;
  description: string;
  valuePct: string;
  valueAmount: string;
  mode: "percentage" | "fixed";
  minSubtotal: string;
  maxRedemptions: string;
  maxPerUser: string;
  planTypes: string[];
  allowedPaymentMethods: string[];
  startsAt: string;
  expiresAt: string;
  stackable: boolean;
  autoApply: boolean;
  visible: boolean;
  active: boolean;
  group: PickedGroup | null;
};

function emptyDraft(): Draft {
  return {
    publicId: null,
    code: "",
    kind: "percentage",
    name: "",
    description: "",
    valuePct: "",
    valueAmount: "",
    mode: "fixed",
    minSubtotal: "",
    maxRedemptions: "",
    maxPerUser: "",
    planTypes: [],
    allowedPaymentMethods: [],
    startsAt: "",
    expiresAt: "",
    stackable: false,
    autoApply: false,
    visible: true,
    active: true,
    group: null,
  };
}

function toDraft(c: CouponRow, tz: string): Draft {
  return {
    publicId: c.publicId,
    code: c.code,
    kind: c.kind,
    name: c.name,
    description: c.description ?? "",
    valuePct: c.valuePct == null ? "" : String(Number(c.valuePct)),
    valueAmount: c.valueAmount == null ? "" : String(Number(c.valueAmount)),
    mode: c.config?.kind === "first_order" ? c.config.mode : "fixed",
    minSubtotal: c.minSubtotal == null ? "" : String(Number(c.minSubtotal)),
    maxRedemptions: c.maxRedemptions == null ? "" : String(c.maxRedemptions),
    maxPerUser: c.maxPerUser == null ? "" : String(c.maxPerUser),
    planTypes: c.planTypes,
    allowedPaymentMethods: c.allowedPaymentMethods,
    startsAt: toLocalInput(c.startsAt, tz),
    expiresAt: toLocalInput(c.expiresAt, tz),
    stackable: c.stackable,
    autoApply: c.autoApply,
    visible: c.visible,
    active: c.active,
    group: c.customerGroupPublicId ? { publicId: c.customerGroupPublicId, name: c.groupName ?? "Group", memberCount: 0 } : null,
  };
}

function couponValue(c: CouponRow, money: (s: string | null) => string): string {
  switch (c.kind) {
    case "percentage":
      return pct(c.valuePct);
    case "fixed":
      return money(c.valueAmount);
    case "first_order":
      return c.config?.kind === "first_order" && c.config.mode === "percentage"
        ? pct(c.valuePct)
        : money(c.valueAmount);
    case "free_delivery":
      return "Free delivery";
    case "rep_daily":
      return "Capped";
    case "rep_code":
      return money(c.valueAmount);
  }
}

function YesNo({ value }: { value: boolean }) {
  return value ? <Badge variant="outline">Yes</Badge> : <span className="text-muted-foreground">No</span>;
}

// Single source of truth for the table's columns. DataTable renders the header
// and DataTable.Skeleton renders the loading twin from this same array, so the
// two can never drift. "value" is computed across kinds and "actions" is a pure
// action cell — neither is server-sortable.
const COLUMNS: readonly Column<CouponSortColumn | "value" | "actions">[] = [
  { key: "code", label: "Code", sortable: true },
  { key: "kind", label: "Kind", sortable: true },
  { key: "value", label: "Value", align: "right" },
  { key: "autoApply", label: "Auto-apply", sortable: true, width: "w-24" },
  { key: "visible", label: "Visible", sortable: true, width: "w-24" },
  { key: "window", label: "Window", sortable: true },
  { key: "stackable", label: "Stackable", sortable: true, width: "w-24" },
  { key: "status", label: "Status", sortable: true },
  // Two icon buttons; sized so the table fits the card without a sideways scroll.
  { key: "actions", label: "", width: "w-20" },
];

export function CouponsManager({
  coupons,
  paymentMethods,
  foodCategories,
  stats,
  sort,
  pagination,
  spec,
  presetGroup = null,
}: {
  presetGroup?: PickedGroup | null;
  coupons: CouponRow[];
  paymentMethods: { value: string; label: string }[];
  foodCategories: { value: string; label: string }[];
  stats: StatItem[];
  sort: SortState<CouponSortColumn>;
  pagination: { page: number; size: number };
  spec: FacetDef[];
}) {
  const fmt = useFormatMoney();
  const currency = useAppCurrency();
  const money = (v: string | null) => (v == null ? "—" : fmt(Number(v)));
  const router = useRouter();
  const tz = useTimezone();
  const [pending, start] = React.useTransition();
  const [draft, setDraft] = React.useState<Draft | null>(() => (presetGroup ? { ...emptyDraft(), group: presetGroup, autoApply: false } : null));

  const open = (d: Draft) => setDraft(d);

  const submit = () => {
    if (!draft) return;
    if (!draft.code.trim() || !draft.name.trim()) {
      toast.error("Code and name are required");
      return;
    }
    const patch = {
      code: draft.code.trim(),
      kind: draft.kind,
      name: draft.name.trim(),
      description: draft.description.trim() || null,
      valuePct: numOrNull(draft.valuePct),
      valueAmount: numOrNull(draft.valueAmount),
      mode: draft.mode,
      minSubtotal: numOrNull(draft.minSubtotal),
      maxRedemptions: numOrNull(draft.maxRedemptions),
      maxPerUser: numOrNull(draft.maxPerUser),
      stackable: draft.stackable,
      autoApply: draft.autoApply,
      visible: draft.visible,
      planTypes: draft.planTypes,
      allowedPaymentMethods: draft.allowedPaymentMethods,
      startsAt: fromLocalInput(draft.startsAt, tz),
      expiresAt: fromLocalInput(draft.expiresAt, tz),
      active: draft.active,
      customerGroupPublicId: draft.group?.publicId ?? null,
    };
    start(async () => {
      try {
        await unwrapAction(saveCoupon(draft.publicId, patch));
        toast.success(draft.publicId ? "Coupon updated" : "Coupon created");
        setDraft(null);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Failed to save coupon");
      }
    });
  };

  const toggleActive = (c: CouponRow) => {
    start(async () => {
      try {
        await unwrapAction(setCouponActive(c.publicId, !c.active));
        toast.success(c.active ? "Coupon disabled" : "Coupon enabled");
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Failed to update coupon");
      }
    });
  };

  return (
    <div className="grid grid-cols-1 gap-6">
    <DiscountStats items={stats} />
    <SectionCard
      bleed
      title="Coupons"
      subtitle="Codes customers enter at checkout. Staff codes and rep daily coupons live on the Staff codes tab."
      action={
        <Button size="sm" onClick={() => open(emptyDraft())}>
          <PlusIcon className="size-4" />
          New coupon
        </Button>
      }
    >
      <DataTable
        columns={COLUMNS}
        rows={coupons}
        rowKey={(c) => c.publicId}
        sort={sort}
        filters={<ListSearchFilters spec={spec} placeholder="Search coupons…" shortPlaceholder="Search…" />}
        pagination={pagination}
        rowClassName={(c) => (c.active ? "" : "opacity-60")}
        emptyIcon={TicketPercentIcon}
        emptyMessage="No coupons yet."
        emptySearchMessage="No coupons match your search."
        emptyAction={
          <Button size="sm" onClick={() => open(emptyDraft())}>
            <PlusIcon className="size-4" />
            New coupon
          </Button>
        }
        renderRow={(c) => (
          <>
            <TableCell>
              <div className="grid gap-0.5">
                <span className="font-mono text-sm font-medium">{c.code}</span>
                <span className="text-muted-foreground text-xs">{c.name}</span>
              </div>
            </TableCell>
            <TableCell>
              <Badge variant="secondary">{KIND_LABELS[c.kind]}</Badge>
            </TableCell>
            <TableCell numeric className="text-right tabular-nums">{couponValue(c, money)}</TableCell>
            <TableCell>
              <YesNo value={c.autoApply} />
            </TableCell>
            <TableCell>
              <YesNo value={c.visible} />
            </TableCell>
            <TableCell numeric className="text-muted-foreground tabular-nums whitespace-nowrap text-sm">
              {formatWindow(c.startsAt, c.expiresAt, tz)}
            </TableCell>
            <TableCell>
              <YesNo value={c.stackable} />
            </TableCell>
            <TableCell>
              {c.active ? (
                <Badge variant="outline">Active</Badge>
              ) : (
                <Badge variant="destructive">Disabled</Badge>
              )}
            </TableCell>
            <TableCell>
              <div className="flex justify-end gap-1">
                <RowActionTooltipButton icon={PencilIcon} label={`Edit ${c.code}`} hint="Edit" onClick={() => open(toDraft(c, tz))} />
                <RowActionTooltipButton
                  icon={c.active ? XIcon : RotateCcwIcon}
                  label={`${c.active ? "Disable" : "Enable"} ${c.code}`}
                  hint={c.active ? "Disable" : "Enable"}
                  disabled={pending}
                  onClick={() => toggleActive(c)}
                />
              </div>
            </TableCell>
          </>
        )}
      />

      <Dialog open={draft !== null} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          {draft && (
            <>
              <DialogHeader>
                <DialogTitle>{draft.publicId ? "Edit coupon" : "New coupon"}</DialogTitle>
                <DialogDescription>
                  Typed fields only — the value inputs change with the coupon kind.
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 py-1">
                <div className="grid gap-1.5">
                  <Label htmlFor="cpn-code">Code</Label>
                  <Input
                    id="cpn-code"
                    autoFocus
                    className="font-mono"
                    placeholder="WELCOME10"
                    value={draft.code}
                    onChange={(e) => setDraft({ ...draft, code: e.target.value })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="cpn-name">Name</Label>
                  <Input
                    id="cpn-name"
                    placeholder="Welcome offer"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label>Kind</Label>
                  <Select value={draft.kind} onValueChange={(v) => setDraft({ ...draft, kind: v as CouponKind, group: v === "rep_daily" || v === "rep_code" ? null : draft.group })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CREATABLE_KINDS.map((k) => (
                        <SelectItem key={k} value={k}>
                          {KIND_LABELS[k]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {draft.kind === "first_order" && (
                  <div className="grid gap-1.5">
                    <Label>Discount mode</Label>
                    <Select
                      value={draft.mode}
                      onValueChange={(v) => setDraft({ ...draft, mode: v as "percentage" | "fixed" })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="percentage">Percentage</SelectItem>
                        <SelectItem value="fixed">Fixed amount</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {(draft.kind === "percentage" ||
                  (draft.kind === "first_order" && draft.mode === "percentage")) && (
                  <NumberField
                    id="cpn-pct"
                    label="Percentage off"
                    suffix="%"
                    min={0}
                    max={100}
                    value={draft.valuePct}
                    onChange={(v) => setDraft({ ...draft, valuePct: v })}
                  />
                )}
                {(draft.kind === "fixed" || (draft.kind === "first_order" && draft.mode === "fixed")) && (
                  <NumberField
                    id="cpn-amt"
                    label="Amount off"
                    prefix={currencySymbol(currency)}
                    min={0}
                    value={draft.valueAmount}
                    onChange={(v) => setDraft({ ...draft, valueAmount: v })}
                  />
                )}
                {draft.kind === "free_delivery" && (
                  <p className="text-muted-foreground rounded-lg border px-3 py-2 text-xs">
                    Free delivery resolves to $0 until a discrete delivery line exists in pricing.
                  </p>
                )}

                <div className="grid gap-1.5">
                  <Label>Food categories</Label>
                  <Multiselect
                    options={foodCategories}
                    value={draft.planTypes}
                    onChange={(v) => setDraft({ ...draft, planTypes: v })}
                    placeholder="All food categories"
                    searchPlaceholder="Search food categories..."
                    emptyText="No food category found."
                  />
                  <p className="text-muted-foreground text-xs">Leave empty to allow all plans.</p>
                </div>

                <div className="grid gap-1.5">
                  <Label>Payment methods</Label>
                  <Multiselect
                    options={paymentMethods}
                    value={draft.allowedPaymentMethods}
                    onChange={(v) => setDraft({ ...draft, allowedPaymentMethods: v })}
                    placeholder="All payment methods"
                    searchPlaceholder="Search methods..."
                    emptyText="No payment method found."
                  />
                  <p className="text-muted-foreground text-xs">Leave empty to allow every payment method.</p>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <NumberField
                    id="cpn-min"
                    label="Min subtotal"
                    prefix={currencySymbol(currency)}
                    min={0}
                    value={draft.minSubtotal}
                    onChange={(v) => setDraft({ ...draft, minSubtotal: v })}
                  />
                  <NumberField
                    id="cpn-maxr"
                    label="Total uses (all customers)"
                    min={1}
                    step={1}
                    value={draft.maxRedemptions}
                    onChange={(v) => setDraft({ ...draft, maxRedemptions: v })}
                  />
                  <NumberField
                    id="cpn-maxu"
                    label="Max uses (per account)"
                    min={1}
                    step={1}
                    value={draft.maxPerUser}
                    onChange={(v) => setDraft({ ...draft, maxPerUser: v })}
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="grid gap-1.5">
                    <Label htmlFor="cpn-start">Starts at ({tzLabel(tz)})</Label>
                    <DateTimeInput
                      clearable
                      id="cpn-start"
                      value={draft.startsAt}
                      onChange={(v) => setDraft({ ...draft, startsAt: v })}
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="cpn-end">Expires at ({tzLabel(tz)})</Label>
                    <DateTimeInput
                      clearable
                      id="cpn-end"
                      value={draft.expiresAt}
                      onChange={(v) => setDraft({ ...draft, expiresAt: v })}
                    />
                  </div>
                </div>

                {draft.kind !== "rep_daily" && draft.kind !== "rep_code" && (
                  <div className="grid gap-1.5">
                    <Label htmlFor="cpn-group">Restrict to customer group</Label>
                    <GroupPicker
                      id="cpn-group"
                      noneLabel="Everyone"
                      value={draft.group}
                      onChange={(g) => setDraft({ ...draft, group: g, autoApply: g ? false : draft.autoApply })}
                    />
                    <p className="text-muted-foreground text-xs">Only members can use the code. Recorded on the group&apos;s activity.</p>
                  </div>
                )}
                <ToggleRow
                  id="cpn-auto"
                  label="Auto-apply"
                  hint={
                    draft.group
                      ? "Not available for group-only coupons."
                      : "Applies automatically at checkout when valid — no code needed; great for festival/launch promos."
                  }
                  disabled={draft.group != null}
                  checked={draft.autoApply}
                  onChange={(v) => setDraft({ ...draft, autoApply: v })}
                />
                <ToggleRow
                  id="cpn-visible"
                  label="Visible to customers"
                  hint="Show this code under Available for you on checkout and other customer coupon lists. Turn off for private/manual-entry codes; customers can still type the code if Active."
                  checked={draft.visible}
                  onChange={(v) => setDraft({ ...draft, visible: v })}
                />
                <ToggleRow
                  id="cpn-stack"
                  label="Stackable"
                  hint="Stackable coupons (auto-applied or entered) combine into the best discount; may also ride alongside one rep daily coupon. Leave off to require this coupon be used alone."
                  checked={draft.stackable}
                  onChange={(v) => setDraft({ ...draft, stackable: v })}
                />
                <ToggleRow
                  id="cpn-active"
                  label="Active"
                  hint="Inactive coupons are rejected at checkout."
                  checked={draft.active}
                  onChange={(v) => setDraft({ ...draft, active: v })}
                />
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setDraft(null)} disabled={pending}>
                  Cancel
                </Button>
                <Button onClick={submit} disabled={pending}>
                  {draft.publicId ? "Save" : "Create"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </SectionCard>
    </div>
  );
}

// Loading twin: same SectionCard + the DataTable skeleton fed the SAME COLUMNS,
// so header/columns can never drift from the live table.
export function CouponsManagerSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-6">
      <DiscountStatsSkeleton />
      <SectionCard
        bleed
        title="Coupons"
        subtitle="Codes customers enter at checkout. Staff codes and rep daily coupons live on the Staff codes tab."
        action={<Skeleton className="h-8 w-28" />}
      >
        <TableRowsSkeleton columns={COLUMNS} search="Search coupons…" filters={["Kind", "Status", "Auto-apply"]} firstColumnLines={2} />
      </SectionCard>
    </div>
  );
}
