import { FormError } from "@foundry/ui/admin/form-error";
import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Textarea } from "@foundry/ui/admin/textarea";
import { toast } from "@foundry/ui/admin/toast";
import { useRouter } from "@tanstack/react-router";
import { type FormEvent, useEffect, useState } from "react";
import { customerCoinsFn } from "../../lib/coins/coins.fns";
import { errorText } from "../../lib/error-copy";
import { createOrderFn, newOrderDataFn, orderQuoteFn } from "../../lib/orders/orders.fns";
import { firstDeliveryFrom, formatAed, fromIso, isDeliveryDay, toIso } from "../../lib/plan-builder";
import { defaultPick, type PeriodPick, resolvePick } from "../../lib/order-periods/period";
import { pickHint, pickKey } from "../../lib/orders/meal-pick";
import type { PayBy } from "../../lib/orders/pay-by";
import { defaultSize } from "../../lib/portion-sizes/pick";
import { deliveryDaysLabel, orderRules } from "../../lib/rules";
import { spendLabel, useUsableCoins } from "../coins/use-coins";
import { Choice, Field } from "../customers/forms";
import { StartDate } from "../subscribe/date-picker";
import { PeriodPicker, Section } from "../subscribe/period-picker";
import { CustomDates, isOpenStart } from "./custom-dates";
import { useQuote } from "../subscribe/summary";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";

const PAY_CHOICES: readonly { value: PayBy; label: string }[] = [
  { value: "prepaid", label: "Pay first" },
  { value: "cash", label: "Cash on delivery" },
];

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
  const [choice, setChoice] = useState<Partial<PeriodPick>>({});
  const [end, setEnd] = useState("");
  // Null only while the kitchen sells no order period.
  const terms = defaultPick(data.periods, choice);
  const period = data.periods.find((p) => p.id === terms?.period);
  const custom = period?.unit === "custom";
  const rules = orderRules(data.rules, terms?.set.split(","));
  const earliest = firstDeliveryFrom(fromIso(data.earliest), rules);
  // Until staff pick one this set can deliver: the first day it can. Custom dates stay as typed.
  const start = custom || (pickedStart >= toIso(earliest) && isDeliveryDay(fromIso(pickedStart), rules)) ? pickedStart : toIso(earliest);
  const asked = custom ? { ...terms!, start, end } : (terms ?? {});
  const sold = custom && !isOpenStart(start, earliest, rules) ? null : resolvePick(data.periods, asked, data.rules);
  const [notes, setNotes] = useState(prefill.notes ?? "");
  const [slot, setSlot] = useState("");
  const [payBy, setPayBy] = useState<PayBy>("prepaid");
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
  const quote = useQuote(dayPrice === undefined || !sold ? undefined : size?.id, asked, size && pickKey(size.times, picked), undefined, orderQuoteFn);
  const total = quote?.totalAed ?? null;
  const coins = useUsableCoins(customerId && total !== null ? `${customerId}:${total}` : null, () => customerCoinsFn({ data: { customerId, subtotalAed: total! } }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!customerId) return setError("Pick a customer.");
    if (!size) return setError("Pick a meal size.");
    if (!sold) return setError(custom ? "Pick the start and end date." : "Pick an order period.");
    setPending(true);
    try {
      const res = await createOrderFn({ data: { customerId, mealSizeId: size.id, meals: picked, periodId: sold.period.id, weekdays: sold.codes, count: sold.count, startDate: start, endDate: custom ? end : undefined, payBy, addressId: address || undefined, notes, inquiryId, useCoins: coins.on, deliverySlot: slot || undefined } });
      if (!res.ok) {
        if (res.code === "coins_changed") coins.reload();
        return setError(errorText(new Error(res.code)));
      }
      toast.success(payBy === "prepaid" ? "Order created. It starts once it is paid." : "Order created");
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
      {data.slots.length ? (
        <Field id="ord-slot" label="Delivery time">
          <Choice id="ord-slot" value={slot} onChange={setSlot} placeholder="Pick a time slot" options={data.slots.map((s) => ({ value: s, label: s.replace("-", " – ") }))} />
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
            {pickHint(size.rule)}
          </p>
        </fieldset>
        <div className="grid min-w-0 gap-6 sm:col-span-2">
          <PeriodPicker periods={data.periods} value={terms} onChange={setChoice} />
          <Section title="When do we start?">
            {custom ? (
              <CustomDates start={start} end={end} earliest={earliest} rules={rules} fewest={period.days} onChange={(from, to) => { setStart(from); setEnd(to); }} />
            ) : (
              <StartDate value={start} days={sold?.days ?? 0} rules={rules} earliest={earliest} onPick={setStart} />
            )}
          </Section>
        </div>
        <p className="grid justify-items-end sm:col-span-2" aria-live="polite">
          <span className="font-mono text-base tabular-nums">{total === null ? "—" : formatAed(Math.round((total - coins.offAed) * 100) / 100)}</span>
          {quote && quote.discountAed > 0 ? <span className="text-xs text-muted-foreground">{`${quote.discountLabel}: ${formatAed(quote.discountAed)} off`}</span> : null}
        </p>
      </div>
      {coins.usable ? (
        <Checkbox checked={coins.on} onChange={coins.setTicked}>
          {spendLabel(coins.usable)}
        </Checkbox>
      ) : null}
      <Field id="ord-pay" label="Payment">
        <Choice id="ord-pay" value={payBy} onChange={setPayBy} placeholder="Payment" options={PAY_CHOICES} />
        <p className="text-xs text-muted-foreground">{payBy === "prepaid" ? "The plan starts once it is paid in full." : "The plan starts now. The driver takes the money."}</p>
      </Field>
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
