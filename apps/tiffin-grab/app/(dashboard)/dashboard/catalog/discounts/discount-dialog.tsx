"use client";

import { useState } from "react";
import { useRouter } from "@/lib/web/navigation";
import { Loader2Icon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@foundry/ui/select";
import { Switch } from "@foundry/ui/switch";
import { useAppCurrency } from "@/components/app-currency";
import { formatDiscount } from "@/lib/format/currency";
import { ResponsiveDialog } from "@/components/ds/index";
import { RESOURCES } from "@/lib/catalog/resource-config";
import { unwrapAction } from "@/lib/actions/unwrap";
import { saveItem } from "@/app/(dashboard)/dashboard/catalog/actions";
import { ALL_TARGETS_LABEL, type DiscountDto, type DiscountKind, type FoodCategoryOption } from "./build-rows";
import { DateInput } from "@/components/dashboard/date-fields";

export interface DiscountDialogOptions {
  frequencies: { publicId: string; name: string; foodCategory: string }[];
  durations: { publicId: string; weeks: number }[];
  mealSizes: { publicId: string; name: string; foodCategory: string }[];
  foodCategories: FoodCategoryOption[];
}

export interface DiscountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  discount?: DiscountDto | null;
  prefill?: { kind: DiscountKind; targetPublicId?: string | null; lockTarget?: boolean };
  options: DiscountDialogOptions;
  onSaved?: () => void;
}

const KIND_LABELS: Record<DiscountKind, string> = { delivery: "Delivery frequency", duration: "Plan length", meal_size: "Meal size" };

// Delivery options and meal sizes belong to one food category; plan lengths are shared by every category.
function targetOptions(kind: DiscountKind, o: DiscountDialogOptions, category: string) {
  if (kind === "delivery") return o.frequencies.filter((f) => f.foodCategory === category).map((f) => ({ value: f.publicId, label: f.name }));
  if (kind === "duration") return o.durations.map((d) => ({ value: d.publicId, label: `${d.weeks} weeks` }));
  return o.mealSizes.filter((m) => m.foodCategory === category).map((m) => ({ value: m.publicId, label: m.name }));
}

/** The category a prefilled target already belongs to, so the picker opens on it. */
function categoryOfTarget(kind: DiscountKind, id: string | null | undefined, o: DiscountDialogOptions): string | undefined {
  if (!id) return undefined;
  if (kind === "delivery") return o.frequencies.find((f) => f.publicId === id)?.foodCategory;
  if (kind === "meal_size") return o.mealSizes.find((m) => m.publicId === id)?.foodCategory;
  return undefined;
}

function targetLabel(kind: DiscountKind, id: string | null, o: DiscountDialogOptions, category: string) {
  if (id == null) return ALL_TARGETS_LABEL[kind].toLowerCase();
  return targetOptions(kind, o, category).find((t) => t.value === id)?.label ?? "";
}

export function DiscountDialog(props: DiscountDialogProps) {
  // Remount per open so the form always starts from the current discount/prefill.
  return props.open ? <Body key={props.discount?.publicId ?? "__new__"} {...props} /> : null;
}

function Body({ onOpenChange, discount, prefill, options, onSaved }: DiscountDialogProps) {
  const currency = useAppCurrency();
  const router = useRouter();
  const editing = Boolean(discount);
  const locked = !editing && Boolean(prefill?.lockTarget);
  const [kind, setKind] = useState<DiscountKind>((discount?.kind as DiscountKind | undefined) ?? prefill?.kind ?? "delivery");
  const [category, setCategory] = useState(discount?.foodCategory ?? categoryOfTarget(prefill?.kind ?? "delivery", prefill?.targetPublicId, options) ?? "tiffin");
  const [name, setName] = useState(discount?.name ?? "");
  const [target, setTarget] = useState<string>(discount ? (discount.targetPublicId ?? "all") : (prefill?.targetPublicId ?? "all"));
  // Only meal-size (list price) rows may be a flat $ amount; the additive kinds are percent-only.
  const [unit, setUnit] = useState<"percent" | "amount">(discount?.amount != null && discount.amount > 0 ? "amount" : "percent");
  const [value, setValue] = useState(discount ? String(discount.amount != null && discount.amount > 0 ? discount.amount : discount.percent) : "");
  const [minWeeks, setMinWeeks] = useState(discount?.minWeeks != null ? String(discount.minWeeks) : "");
  const [minEatingDays, setMinEatingDays] = useState(discount?.minEatingDays != null ? String(discount.minEatingDays) : "");
  const [minTiffins, setMinTiffins] = useState(discount?.minTiffins != null ? String(discount.minTiffins) : "");
  const [startsAt, setStartsAt] = useState(discount?.startsAt ?? "");
  const [endsAt, setEndsAt] = useState(discount?.endsAt ?? "");
  const [active, setActive] = useState(discount?.active ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const chosen = options.foodCategories.find((c) => c.key === category);
  const unit_ = chosen?.unit ?? "tiffin";
  const eatingDays = (chosen?.ordering ?? "days") === "days";
  // The picker is fixed when the target already decides the category.
  const categoryLocked = locked && (kind === "delivery" || kind === "meal_size") && target !== "all";
  const targets = targetOptions(kind, options, category);
  const isFlat = kind === "meal_size" && unit === "amount";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const targetId = target === "all" ? null : target;
    const autoName = `${formatDiscount(isFlat ? { valueAmount: value } : { valuePct: value }, currency)} ${targetLabel(kind, targetId, options, category)}`;
    const values = {
      name: name.trim() || autoName,
      kind, targetId,
      percent: isFlat ? "0" : value,
      amount: isFlat ? value : null,
      minWeeks: kind === "meal_size" ? "" : minWeeks,
      minEatingDays: kind === "delivery" && eatingDays ? minEatingDays : "",
      minTiffins: kind === "meal_size" || eatingDays ? "" : minTiffins,
      foodCategory: category,
      startsAt, endsAt, active,
    };
    const parsed = RESOURCES.discounts.schema.safeParse(values);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[String(i.path[0] ?? "root")] ??= i.message;
      setErrors(next);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await unwrapAction(saveItem("discounts", discount?.publicId ?? null, values));
      onOpenChange(false);
      onSaved?.();
      router.refresh();
    } catch (err) {
      setErrors({ root: err instanceof Error ? err.message : "Save failed" });
    } finally {
      setBusy(false);
    }
  }

  const err = (k: string) => errors[k] ? <p className="text-destructive text-xs" role="alert">{errors[k]}</p> : null;

  return (
    <ResponsiveDialog
      open
      onOpenChange={onOpenChange}
      title={editing ? "Edit discount" : "Add discount"}
      description="Applicable discounts add up, capped by the discount cap."
      contentClassName="flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy} className="min-h-11 sm:min-h-9">Cancel</Button>
          <Button type="submit" form="discount-dialog-form" disabled={busy} className="min-h-11 sm:min-h-9">
            {busy ? <Loader2Icon className="size-4 animate-spin" /> : null}
            {busy ? "Saving…" : "Save"}
          </Button>
        </div>
      }
    >
      <form id="discount-dialog-form" noValidate onSubmit={submit} className="grid gap-5 sm:grid-cols-2">
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor="dd-name">Name <span className="text-muted-foreground font-normal">shown to customers</span></Label>
          <Input id="dd-name" placeholder="e.g. Launch offer" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          {err("name")}
        </div>
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor="dd-category">Food category</Label>
          <Select value={category} disabled={categoryLocked} onValueChange={(v) => { setCategory(v); setTarget("all"); setMinEatingDays(""); }}>
            <SelectTrigger id="dd-category" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              {options.foodCategories.map((c) => <SelectItem key={c.key} value={c.key}>{c.name}{c.active ? "" : " (inactive)"}</SelectItem>)}
            </SelectContent>
          </Select>
          {err("foodCategory")}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="dd-kind">Applies to</Label>
          <Select value={kind} disabled={locked} onValueChange={(v) => { setKind(v as DiscountKind); setTarget("all"); setUnit("percent"); }}>
            <SelectTrigger id="dd-kind" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(KIND_LABELS) as DiscountKind[]).map((k) => <SelectItem key={k} value={k}>{KIND_LABELS[k]}</SelectItem>)}
            </SelectContent>
          </Select>
          {err("kind")}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="dd-target">Target</Label>
          <Select value={target} disabled={locked} onValueChange={setTarget}>
            <SelectTrigger id="dd-target" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{ALL_TARGETS_LABEL[kind]}</SelectItem>
              {targets.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
            </SelectContent>
          </Select>
          {err("targetId")}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="dd-value">{isFlat ? "Discount $ per tiffin" : "Discount %"}</Label>
          <div className="flex gap-2">
            {kind === "meal_size" ? (
              <Select value={unit} onValueChange={(v) => setUnit(v as "percent" | "amount")}>
                <SelectTrigger aria-label="Discount unit" className="w-20 shrink-0"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="percent">%</SelectItem>
                  <SelectItem value="amount">$</SelectItem>
                </SelectContent>
              </Select>
            ) : null}
            <Input id="dd-value" type="number" inputMode="decimal" min={0} max={isFlat ? undefined : 100} step="any" value={value} onChange={(e) => setValue(e.target.value)} />
          </div>
          {err(isFlat ? "amount" : "percent")}
        </div>
        {kind === "meal_size" ? null : (
          <div className="grid gap-1.5">
            <Label htmlFor="dd-min">Min weeks (optional)</Label>
            <Input id="dd-min" type="number" inputMode="numeric" min={1} value={minWeeks} onChange={(e) => setMinWeeks(e.target.value)} />
            {err("minWeeks")}
          </div>
        )}
        {kind !== "meal_size" && !eatingDays ? (
          <div className="grid gap-1.5">
            <Label htmlFor="dd-min-units">Min {unit_}s in the plan (optional)</Label>
            <Input id="dd-min-units" type="number" inputMode="numeric" min={1} value={minTiffins} onChange={(e) => setMinTiffins(e.target.value)} />
            {err("minTiffins")}
          </div>
        ) : null}
        {kind === "delivery" && eatingDays ? (
          <div className="grid gap-1.5">
            <Label htmlFor="dd-min-eat">Min eating days (optional)</Label>
            <Input id="dd-min-eat" type="number" inputMode="numeric" min={1} max={7} value={minEatingDays} onChange={(e) => setMinEatingDays(e.target.value)} />
            {err("minEatingDays")}
          </div>
        ) : null}
        <div className="grid gap-1.5">
          <Label htmlFor="dd-start">Start date (optional)</Label>
          <DateInput id="dd-start" clearable value={startsAt} onChange={setStartsAt} />
          {err("startsAt")}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="dd-end">End date (optional)</Label>
          <DateInput id="dd-end" clearable value={endsAt} onChange={setEndsAt} />
          {err("endsAt")}
        </div>
        <div className="flex items-center gap-2 sm:col-span-2">
          <Switch id="dd-active" checked={active} onCheckedChange={setActive} />
          <Label htmlFor="dd-active">Active</Label>
        </div>
        {errors.root ? <p className="text-destructive text-sm sm:col-span-2" role="alert">{errors.root}</p> : null}
      </form>
    </ResponsiveDialog>
  );
}
