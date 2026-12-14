import { FormError } from "@foundry/ui/admin/form-error";
import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Input } from "@foundry/ui/admin/input";
import { Textarea } from "@foundry/ui/admin/textarea";
import { toast } from "@foundry/ui/admin/toast";
import { useRouter } from "@tanstack/react-router";
import { type FormEvent, useEffect, useState } from "react";
import { customerCoinsFn } from "../../lib/coins/coins.fns";
import { errorText } from "../../lib/error-copy";
import { createOrderFn, newOrderDataFn } from "../../lib/orders/orders.fns";
import { firstDeliveryFrom, formatAed, formatDay, fromIso, isDeliveryDay, lastDelivery, toIso } from "../../lib/plan-builder";
import { daySetLabel, defaultPick, lengthLabel, resolvePick, setKey } from "../../lib/order-periods/period";
import { pickHint, pickKey } from "../../lib/orders/meal-pick";
import { defaultSize } from "../../lib/portion-sizes/pick";
import { deliveryDaysLabel, orderRules } from "../../lib/rules";
import { pctText, priceOrder } from "../../lib/discounts/pricing";
import { spendLabel, useUsableCoins } from "../coins/use-coins";
import { Choice, Field } from "../customers/forms";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";

type Data = NonNullable<Awaited<ReturnType<typeof newOrderDataFn>>>;
export type OrderPrefill = { planKey?: string | null; tier?: string | null; start?: string | null; notes?: string | null };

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
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title="New order" description={`Priced from the kitchen's meal sizes.${data ? ` Deliveries run ${deliveryDaysLabel(data.rules)}.` : ""}`}>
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
  const [planKey, setPlanKey] = useState(prefill.planKey ?? "");
  const [tier, setTier] = useState(prefill.tier ?? "");
  // Every meal time starts on; a new plan or portion turns them all on again.
  const [off, setOff] = useState<string[]>([]);
  // A lead's preferred start only if it is still possible.
  const [pickedStart, setStart] = useState(prefill.start && prefill.start >= data.earliest ? prefill.start : "");
  const [choice, setChoice] = useState<{ period?: string; set?: string }>({});
  const [count, setCount] = useState("1");
  // Null only while the kitchen sells no order period.
  const terms = defaultPick(data.periods, choice);
  const period = data.periods.find((p) => p.id === terms?.period);
  const sold = resolvePick(data.periods, { ...terms, count: Number(count) });
  const rules = orderRules(data.rules, terms?.set.split(","));
  // Until staff pick one: the first day this set can deliver.
  const start = pickedStart || toIso(firstDeliveryFrom(fromIso(data.earliest), rules));
  const [notes, setNotes] = useState(prefill.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // The customer's default address unless staff pick another.
  const address = addressId || addresses.find((a) => a.isDefault)?.id || "";
  // Only what is on sale is offered: a choice that is not falls back to Medium.
  const plans = [...new Map(data.mealSizes.map((m) => [m.planKey, m.planName]))].map(([value, label]) => ({ value, label }));
  const ofPlan = data.mealSizes.filter((m) => m.planKey === planKey);
  const planSizes = ofPlan.length ? ofPlan : data.mealSizes.filter((m) => m.planKey === plans[0]?.value);
  const size = planSizes.find((m) => m.tier === tier) ?? defaultSize(planSizes);
  const picked = size?.times.map((t) => t.key).filter((key) => !off.includes(key)) ?? [];
  // AED a day for the pick; undefined when the pick cannot be sold.
  const dayPrice = size?.prices[pickKey(size.times, picked)];
  const n = sold?.days ?? 0;
  const validStart = Boolean(start) && isDeliveryDay(fromIso(start), rules) && start >= data.earliest;
  // Display only: the server prices the order again from the meal size.
  const quote = size && dayPrice !== undefined && n > 0 ? priceOrder(Math.round(dayPrice * 100), n, data.discounts, { periodId: sold?.period.id, mealSizeId: size.id, maxPct: data.maxDiscountPct }) : null;
  const total = quote ? quote.total / 100 : null;
  const coins = useUsableCoins(customerId && total !== null ? `${customerId}:${total}` : null, () => customerCoinsFn({ data: { customerId, subtotalAed: total! } }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!customerId) return setError("Pick a customer.");
    if (!validStart) return setError("Start on a delivery day, on or after the earliest date.");
    if (!size) return setError("Pick a meal size.");
    if (!sold) return setError(`Take 1 to ${period?.maxCount} of this period.`);
    setPending(true);
    try {
      const res = await createOrderFn({ data: { customerId, mealSizeId: size.id, meals: picked, periodId: sold.period.id, weekdays: sold.codes, count: sold.count, startDate: start, addressId: address || undefined, notes, inquiryId, useCoins: coins.on } });
      if (!res.ok) {
        if (res.code === "coins_changed") coins.reload();
        return setError(errorText(new Error(res.code)));
      }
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

  if (!size) return <FormError error="No meal sizes on sale. Set them in Catalog, Meal sizes." />;
  if (!terms || !period) return <FormError error="No order periods on sale. Set them in Settings." />;
  if (!data.customers.length && !fixedCustomer) return <FormError error="Add a customer first." />;

  return (
    <form onSubmit={submit} className="grid gap-4">
      {fixedCustomer ? null : (
        <Field id="ord-customer" label="Customer">
          <Choice
            id="ord-customer"
            value={customerId}
            onChange={(v) => {
              setCustomerId(v);
              setAddressId("");
              coins.setTicked(false);
            }}
            placeholder="Pick a customer"
            options={data.customers.map((c) => ({ value: c.id, label: c.phone ? `${c.name} · ${c.phone}` : c.name }))}
          />
        </Field>
      )}
      {customerId ? (
        <Field id="ord-address" label="Deliver to">
          {addresses.length ? (
            <Choice id="ord-address" value={address} onChange={setAddressId} placeholder="Pick an address" options={addresses.map((a) => ({ value: a.id, label: a.label }))} />
          ) : (
            <p className="text-sm text-muted-foreground">No address on file. Add one on the customer's page before the first delivery.</p>
          )}
        </Field>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="ord-plan" label="Plan">
          <Choice
            id="ord-plan"
            value={size.planKey}
            onChange={(v) => {
              setPlanKey(v);
              setOff([]);
            }}
            placeholder="Plan"
            options={plans}
          />
        </Field>
        <Field id="ord-tier" label="Portion">
          <Choice
            id="ord-tier"
            value={size.tier}
            onChange={(v) => {
              setTier(v);
              setOff([]);
            }}
            placeholder="Portion"
            options={planSizes.map((m) => ({ value: m.tier, label: m.sizeName }))}
          />
        </Field>
        <fieldset className="grid gap-2 sm:col-span-2" aria-describedby="ord-meals-hint">
          <legend className="mb-2 text-sm font-medium">Meals</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {size.times.map((t) => (
              <Checkbox key={t.key} checked={picked.includes(t.key)} onChange={(on) => setOff(on ? off.filter((k) => k !== t.key) : [...off, t.key])}>
                {t.label}
              </Checkbox>
            ))}
          </div>
          <p id="ord-meals-hint" className="text-xs text-muted-foreground">
            {pickHint(size.times)}
          </p>
        </fieldset>
        <Field id="ord-period" label="Order period">
          <Choice
            id="ord-period"
            value={period.id}
            onChange={(v) => {
              setChoice({ ...choice, period: v });
              setCount("1");
              setStart("");
            }}
            placeholder="Order period"
            options={data.periods.map((p) => ({ value: p.id, label: `${p.label}, ${lengthLabel(p)}` }))}
          />
        </Field>
        <Field id="ord-set" label="Delivery days">
          <Choice
            id="ord-set"
            value={terms.set}
            onChange={(v) => {
              setChoice({ period: period.id, set: v });
              setStart("");
            }}
            placeholder="Delivery days"
            options={period.daySets.map((s) => ({ value: setKey(s), label: daySetLabel(s) }))}
          />
        </Field>
        <Field id="ord-count" label="How many">
          <Input id="ord-count" type="number" inputMode="numeric" min={1} max={period.maxCount} required value={count} onChange={(e) => setCount(e.target.value)} className="w-24" />
        </Field>
        <Field id="ord-start" label="First delivery">
          <Input id="ord-start" type="date" min={data.earliest} required value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <div className="grid content-end gap-1 text-sm">
          <p className="text-muted-foreground">{validStart && n > 0 ? `${n} delivery days, last ${formatDay(lastDelivery(fromIso(start), n, rules))}` : "Pick a delivery day"}</p>
          <p className="grid justify-items-end">
            <span className="font-mono text-base tabular-nums">{total === null ? "—" : formatAed(Math.round((total - coins.offAed) * 100) / 100)}</span>
            {quote && quote.discount > 0 ? <span className="text-xs text-muted-foreground">{`${quote.discountLabel}: ${pctText(quote.discountPct)} off`}</span> : null}
          </p>
        </div>
      </div>
      {coins.usable ? (
        <Checkbox checked={coins.on} onChange={coins.setTicked}>
          {spendLabel(coins.usable)}
        </Checkbox>
      ) : null}
      <Field id="ord-notes" label="Notes (optional)">
        <Textarea id="ord-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <FormError error={error} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || dayPrice === undefined}>
          {pending ? "Creating…" : "Create order"}
        </Button>
      </div>
    </form>
  );
}
