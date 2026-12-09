import { FormError } from "@foundry/console/form-error";
import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@foundry/ui/select";
import { Textarea } from "@foundry/ui/textarea";
import { toast } from "@foundry/ui/toast";
import { useRouter } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { errorText } from "../../lib/error-copy";
import { createOrderFn, newOrderDataFn } from "../../lib/orders/orders.fns";
import { DURATIONS, formatAed, formatDay, fromIso, isDeliveryDay, lastDelivery, MEAL_OPTIONS } from "../../lib/plan-builder";
import { deliveryDaysLabel } from "../../lib/rules";
import { pctText, priceOrder } from "../../lib/discounts/pricing";
import { ResponsiveDialog } from "../responsive-dialog";

type Data = NonNullable<Awaited<ReturnType<typeof newOrderDataFn>>>;
const TIERS = [
  { value: "S", label: "Small" },
  { value: "M", label: "Medium" },
  { value: "L", label: "Large" },
] as const;

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

function Pick({ id, value, options, onChange, placeholder }: { id: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void; placeholder: string }) {
  return (
    <Select value={value} onValueChange={(v) => v && onChange(v as string)}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue placeholder={placeholder}>{options.find((o) => o.value === value)?.label ?? placeholder}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export type OrderPrefill = { planKey?: string | null; tier?: string | null; days?: number | null; start?: string | null; notes?: string | null };

/** New order for a customer. Opened from Orders (pick the customer), a customer's page, or a lead (converts it). */
export function NewOrderDialog({
  customerId: fixedCustomer,
  inquiryId,
  prefill,
  onClose,
  onCreated,
}: { customerId?: string; inquiryId?: string; prefill?: OrderPrefill; onClose: () => void; onCreated: (id: string) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    newOrderDataFn()
      .then((d) => (d ? setData(d) : setLoadError(errorText(new Error("forbidden")))))
      .catch((e) => setLoadError(errorText(e)));
  }, []);

  return (
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title="New order" description={`Priced from the kitchen's plan prices.${data ? ` Deliveries run ${deliveryDaysLabel(data.rules)}.` : ""}`}>
      {data ? (
        <OrderForm data={data} fixedCustomer={fixedCustomer} inquiryId={inquiryId} prefill={prefill} onClose={onClose} onCreated={onCreated} />
      ) : loadError ? (
        <FormError error={loadError} />
      ) : (
        <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p>
      )}
    </ResponsiveDialog>
  );
}

function OrderForm({
  data,
  fixedCustomer,
  inquiryId,
  prefill = {},
  onClose,
  onCreated,
}: { data: Data; fixedCustomer?: string; inquiryId?: string; prefill?: OrderPrefill; onClose: () => void; onCreated: (id: string) => void }) {
  const router = useRouter();
  const [customerId, setCustomerId] = useState(fixedCustomer ?? "");
  const addresses = data.addresses.filter((a) => a.customerId === customerId);
  const [addressId, setAddressId] = useState("");
  const [planKey, setPlanKey] = useState(data.plans.find((p) => p.key === prefill.planKey)?.key ?? data.plans[0]?.key ?? "");
  const [tier, setTier] = useState<"S" | "M" | "L">(prefill.tier === "S" || prefill.tier === "L" ? prefill.tier : "M");
  const [meals, setMeals] = useState<string>("full");
  const [days, setDays] = useState(String(prefill.days ?? 26));
  // A lead's preferred start only if it is still possible.
  const [start, setStart] = useState(prefill.start && prefill.start >= data.earliest ? prefill.start : data.earliest);
  const [notes, setNotes] = useState(prefill.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // The customer's default address unless staff pick another.
  const address = addressId || addresses.find((a) => a.isDefault)?.id || "";
  const plan = data.plans.find((p) => p.key === planKey);
  const n = Number(days);
  const validStart = Boolean(start) && isDeliveryDay(fromIso(start), data.rules) && start >= data.earliest;
  // Display only: the server prices the order again from the plans table.
  const quote = plan && n > 0 ? priceOrder(Math.round(plan.priceAed[tier] * 100), n, data.discounts) : null;
  const total = quote ? quote.total / 100 : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!customerId) return setError("Pick a customer.");
    if (!validStart) return setError("Start on a delivery day, on or after the earliest date.");
    setPending(true);
    try {
      const res = await createOrderFn({ data: { customerId, planKey, tier, meals, days: n, startDate: start, addressId: address || undefined, notes, inquiryId } });
      if (!res.ok) return setError(errorText(new Error(res.code)));
      toast.success("Order created");
      await router.invalidate();
      onClose();
      onCreated(res.id);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  if (!data.plans.length) return <FormError error="No plans yet. Import the kitchen workbook first." />;
  if (!data.customers.length && !fixedCustomer) return <FormError error="Add a customer first." />;

  return (
    <form onSubmit={submit} className="grid gap-4">
      {fixedCustomer ? null : (
        <Field id="ord-customer" label="Customer">
          <Pick
            id="ord-customer"
            value={customerId}
            onChange={(v) => {
              setCustomerId(v);
              setAddressId("");
            }}
            placeholder="Pick a customer"
            options={data.customers.map((c) => ({ value: c.id, label: c.phone ? `${c.name} · ${c.phone}` : c.name }))}
          />
        </Field>
      )}
      {customerId ? (
        <Field id="ord-address" label="Deliver to">
          {addresses.length ? (
            <Pick id="ord-address" value={address} onChange={setAddressId} placeholder="Pick an address" options={addresses.map((a) => ({ value: a.id, label: a.label }))} />
          ) : (
            <p className="text-sm text-muted-foreground">No address on file. Add one on the customer's page before the first delivery.</p>
          )}
        </Field>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="ord-plan" label="Plan">
          <Pick id="ord-plan" value={planKey} onChange={setPlanKey} placeholder="Plan" options={data.plans.map((p) => ({ value: p.key, label: p.name }))} />
        </Field>
        <Field id="ord-tier" label="Portion">
          <Pick id="ord-tier" value={tier} onChange={(v) => setTier(v as typeof tier)} placeholder="Portion" options={[...TIERS]} />
        </Field>
        <Field id="ord-meals" label="Meals">
          <Pick id="ord-meals" value={meals} onChange={setMeals} placeholder="Meals" options={MEAL_OPTIONS.map((m) => ({ value: m.id, label: m.label }))} />
        </Field>
        <Field id="ord-days" label="Delivery days">
          <div className="flex gap-2">
            <Input id="ord-days" type="number" inputMode="numeric" min={1} max={312} required value={days} onChange={(e) => setDays(e.target.value)} className="w-24" />
            <div className="flex flex-wrap gap-1">
              {DURATIONS.map((d) => (
                <Button key={d.days} type="button" size="sm" variant={n === d.days ? "secondary" : "ghost"} onClick={() => setDays(String(d.days))}>
                  {d.days}
                </Button>
              ))}
            </div>
          </div>
        </Field>
        <Field id="ord-start" label="First delivery">
          <Input id="ord-start" type="date" min={data.earliest} required value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <div className="grid content-end gap-1 text-sm">
          <p className="text-muted-foreground">{validStart && n > 0 ? `Last delivery ${formatDay(lastDelivery(fromIso(start), n, data.rules))}` : "Pick a delivery day"}</p>
          <p className="grid justify-items-end">
            <span className="font-mono text-base tabular-nums">{total === null ? "—" : formatAed(total)}</span>
            {quote && quote.discount > 0 ? <span className="text-xs text-muted-foreground">{`${quote.discountLabel}: ${pctText(quote.discountPct)} off`}</span> : null}
          </p>
        </div>
      </div>
      <Field id="ord-notes" label="Notes (optional)">
        <Textarea id="ord-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <FormError error={error} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create order"}
        </Button>
      </div>
    </form>
  );
}
