import { Button, type ButtonProps } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { FormError } from "@foundry/ui/admin/form-error";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { Textarea } from "@foundry/ui/admin/textarea";
import { toast } from "@foundry/ui/admin/toast";
import { useRouteContext } from "@tanstack/react-router";
import { CalculatorIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { errorText } from "../../lib/error-copy";
import { createEstimateLinkFn } from "../../lib/estimate/estimate.fns";
import { estimateMessage } from "../../lib/estimate/message";
import { vatText } from "../../lib/vat";
import { resolvePick } from "../../lib/order-periods/period";
import { pickHint, pickKey, pickLabel } from "../../lib/orders/meal-pick";
import { formatAed, startWindow } from "../../lib/plan-builder";
import { changedPicks, type ChoiceSearch, type Offer, rulesFor, sizeFor, withDefaults } from "../../lib/subscribe/choices";
import { offerFn } from "../../lib/subscribe/public.fns";
import { Choice, Field } from "../customers/forms";
import { CustomDates, isOpenStart } from "../orders/custom-dates";
import { PeriodPicker } from "../subscribe/period-picker";
import { useQuote } from "../subscribe/summary";

type Prefill = { initial?: ChoiceSearch; name?: string | null };

/** The Estimate button and its dialog; nothing for staff who cannot create orders. */
export function EstimateButton({ initial, name, ...button }: Prefill & Omit<ButtonProps, "name" | "onClick" | "children" | "prefix">) {
  const { shell } = useRouteContext({ from: "/app/staff" });
  const [open, setOpen] = useState(false);
  if (!shell.permissions.includes("order:create")) return null;
  return (
    <>
      <Button variant="outline" {...button} onClick={() => setOpen(true)} prefix={<CalculatorIcon />}>
        Estimate
      </Button>
      {open ? <EstimateDialog initial={initial} name={name} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function EstimateDialog({ initial, name, onClose }: Prefill & { onClose: () => void }) {
  const [offer, setOffer] = useState<Offer | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    offerFn()
      .then((o) => setOffer(o as Offer))
      .catch((e) => setError(errorText(e)));
  }, []);

  return (
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title="Estimate" description="The same price the customer sees in the plan builder.">
      {offer?.sizes.length && offer.periods.length ? (
        <EstimateForm offer={offer} initial={initial} name={name} />
      ) : offer ? (
        <FormError error={offer.sizes.length ? "No order periods on sale. Set them in Settings." : "No meal sizes on sale. Set them in Catalog, Meal sizes."} />
      ) : error ? (
        <FormError error={error} />
      ) : (
        <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p>
      )}
    </ResponsiveDialog>
  );
}

function EstimateForm({ offer, initial = {}, name }: Prefill & { offer: Offer }) {
  const [choice, setChoice] = useState<ChoiceSearch>(initial);
  const c = withDefaults({ ...choice, start: undefined, end: undefined }, offer);
  const [swapped] = useState(() => changedPicks(initial, offer));
  // Kept apart from `choice`: a half typed date must not look like one that has passed and change the period.
  const [dates, setDates] = useState({ start: initial.start ?? "", end: initial.end ?? "" });
  const planSizes = offer.sizes.filter((s) => s.planKey === c.plan);
  const { times, rule } = planSizes.find((s) => s.tier === c.portion)!;
  // The ticks are kept as they are: withDefaults would tick everything again on a pick that is not sold.
  const picked = (choice.meals ?? c.meals!).split(",");
  const meals = pickKey(times, picked);
  const size = sizeFor(offer.sizes, { ...c, meals });
  const period = offer.periods.find((p) => p.id === c.period)!;
  const custom = period.unit === "custom";
  const terms = { period: c.period!, set: c.set!, count: c.count!, ...(custom && dates) };
  const rules = rulesFor(offer, c.set);
  const openStart = !custom || isOpenStart(dates.start, startWindow(new Date(offer.now), rules).earliest, rules);
  const sold = openStart ? resolvePick(offer.periods, terms, offer.rules) : null;
  const quote = useQuote(sold ? size?.id : undefined, terms, meals);

  const key = `${size?.id}:${Object.values(terms).join(":")}:${meals}`;
  const [manual, setManual] = useState<{ key: string; text?: string; error?: string }>();
  const made = useRef<{ key: string; url: Promise<string> }>(undefined);
  // One stored link per set of picks, however often it is copied.
  function linkFor() {
    if (made.current?.key !== key) {
      const url = createEstimateLinkFn({ data: { plan: c.plan!, portion: c.portion!, meals, ...terms } }).then((r) => {
        if (typeof r !== "string") throw new Error(r.code);
        return r;
      });
      made.current = { key, url };
      url.catch(() => {
        if (made.current?.url === url) made.current = undefined;
      });
      return url;
    }
    return made.current.url;
  }

  async function copy(kind: "message" | "link") {
    setManual(undefined);
    const text = linkFor().then((link) =>
      kind === "link"
        ? link
        : estimateMessage({ name: name ?? undefined, planName: size!.planName, portion: size!.sizeName, meals: pickLabel(new Map(times.map((t) => [t.key, t.label])), meals), days: sold!.days, totalAed: quote!.totalAed, vatBps: quote!.vatBps, link }),
    );
    try {
      // Safari only copies from the tap itself, so the clipboard gets the promise, not the finished text.
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })) })]);
      toast.success(kind === "link" ? "Link copied" : "WhatsApp message copied");
    } catch {
      await text.then(
        (t) => setManual({ key, text: t }),
        (e) => setManual({ key, error: errorText(e) }),
      );
    }
  }

  return (
    <div className="grid gap-4">
      {swapped ? (
        <p role="status" className="text-xs text-muted-foreground">
          Some choices on this record are not on sale. Check the picks below.
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="est-plan" label="Plan">
          <Choice
            id="est-plan"
            value={c.plan!}
            onChange={(plan) => setChoice({ ...choice, plan, meals: undefined })}
            placeholder="Plan"
            options={[...new Map(offer.sizes.map((s) => [s.planKey, { value: s.planKey, label: s.planName }])).values()]}
          />
        </Field>
        <Field id="est-portion" label="Portion">
          <Choice
            id="est-portion"
            value={c.portion!}
            onChange={(portion) => setChoice({ ...choice, portion, meals: undefined })}
            placeholder="Portion"
            options={planSizes.map((s) => ({ value: s.tier, label: s.sizeName }))}
          />
        </Field>
        <fieldset className="grid gap-2 sm:col-span-2" aria-describedby="est-meals-hint">
          <legend className="mb-2 text-sm font-medium">Meals</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {times.map((t) => (
              <Checkbox key={t.key} checked={picked.includes(t.key)} onChange={(on) => setChoice({ ...choice, meals: (on ? [...picked, t.key] : picked.filter((k) => k !== t.key)).join(",") })}>
                {t.label}
              </Checkbox>
            ))}
          </div>
          <p id="est-meals-hint" className="text-xs text-muted-foreground">
            {pickHint(times, rule)}
          </p>
        </fieldset>
        <div className="min-w-0 sm:col-span-2">
          <PeriodPicker periods={offer.periods} value={{ period: c.period!, set: c.set!, count: c.count! }} onChange={(next) => setChoice({ ...choice, ...next })} />
        </div>
        {custom ? (
          <div className="sm:col-span-2">
            <CustomDates {...dates} earliest={startWindow(new Date(offer.now), rules).earliest} rules={rules} fewest={period.days} onChange={(start, end) => setDates({ start, end })} />
          </div>
        ) : null}
      </div>
      <p className="grid justify-items-end" aria-live="polite">
        <span className="font-mono text-base tabular-nums">{quote ? formatAed(quote.totalAed) : "—"}</span>
        <span className="text-xs text-muted-foreground">{!size || quote === null ? "No price for these picks" : !sold ? "Pick the dates to see the price" : quote?.discountLabel}</span>
        {quote?.vatBps ? <span className="text-xs text-muted-foreground">{vatText(quote.totalAed, quote.vatBps)}</span> : null}
      </p>
      {manual?.key === key && manual.error ? <FormError error={manual.error} /> : null}
      {manual?.key === key && manual.text ? <Textarea aria-label="Copy by hand" readOnly rows={manual.text.split("\n").length} value={manual.text} onFocus={(e) => e.currentTarget.select()} /> : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={!quote || !sold} onClick={() => void copy("link")}>
          Copy link
        </Button>
        <Button type="button" disabled={!quote || !sold} onClick={() => void copy("message")}>
          Copy WhatsApp message
        </Button>
      </div>
    </div>
  );
}
