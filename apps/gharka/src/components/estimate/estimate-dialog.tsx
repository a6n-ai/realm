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
import { pickHint, pickKey, pickLabel } from "../../lib/orders/meal-pick";
import { formatAed, PORTIONS, TIER_OF } from "../../lib/plan-builder";
import { changedPicks, type ChoiceSearch, type Offer, sizeFor, withDefaults } from "../../lib/subscribe/choices";
import { offerFn } from "../../lib/subscribe/public.fns";
import { Choice, Field } from "../customers/forms";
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
      {offer?.sizes.length ? (
        <EstimateForm offer={offer} initial={initial} name={name} />
      ) : offer ? (
        <FormError error="No meal sizes on sale. Set them in Catalog, Meal sizes." />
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
  const c = withDefaults(choice, offer);
  const [swapped] = useState(() => changedPicks(initial, offer));
  const planSizes = offer.sizes.filter((s) => s.planKey === c.plan);
  const times = planSizes.find((s) => s.tier === TIER_OF[c.portion!])!.times;
  // The ticks are kept as they are: withDefaults would tick everything again on a pick that is not sold.
  const picked = (choice.meals ?? c.meals!).split(",");
  const meals = pickKey(times, picked);
  const size = sizeFor(offer.sizes, { ...c, meals });
  const quote = useQuote(size?.id, c.days, c.freq, meals);

  const key = `${size?.id}:${c.days}:${c.freq}:${meals}`;
  const [manual, setManual] = useState<{ key: string; text?: string; error?: string }>();
  const made = useRef<{ key: string; url: Promise<string> }>(undefined);
  // One stored link per set of picks, however often it is copied.
  function linkFor() {
    if (made.current?.key !== key) {
      const url = createEstimateLinkFn({ data: { plan: c.plan!, portion: c.portion!, meals, freq: c.freq, days: c.days! } }).then((r) => {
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
        : estimateMessage({ name: name ?? undefined, planName: size!.planName, portion: PORTIONS.find((p) => p.id === c.portion)!.label, meals: pickLabel(new Map(times.map((t) => [t.key, t.label])), meals), days: c.days!, totalAed: quote!.totalAed, vatBps: quote!.vatBps, link }),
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
            options={PORTIONS.filter((p) => planSizes.some((s) => s.tier === TIER_OF[p.id])).map((p) => ({ value: p.id, label: p.label }))}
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
            {pickHint(times)}
          </p>
        </fieldset>
        {offer.frequencies.length ? (
          <Field id="est-freq" label="Delivery">
            <Choice id="est-freq" value={c.freq!} onChange={(freq) => setChoice({ ...choice, freq })} placeholder="Delivery" options={offer.frequencies.map((f) => ({ value: f.id, label: f.name }))} />
          </Field>
        ) : null}
        <Field id="est-days" label="Days">
          <Choice
            id="est-days"
            value={String(c.days)}
            onChange={(days) => setChoice({ ...choice, days: Number(days) })}
            placeholder="Days"
            options={offer.durations.map((d) => ({ value: String(d), label: offer.durationLabels[d] ? `${d} days (${offer.durationLabels[d]})` : `${d} days` }))}
          />
        </Field>
      </div>
      <p className="grid justify-items-end" aria-live="polite">
        <span className="font-mono text-base tabular-nums">{quote ? formatAed(quote.totalAed) : "—"}</span>
        <span className="text-xs text-muted-foreground">{!size || quote === null ? "No price for these picks" : quote?.discountLabel}</span>
        {quote?.vatBps ? <span className="text-xs text-muted-foreground">{vatText(quote.totalAed, quote.vatBps)}</span> : null}
      </p>
      {manual?.key === key && manual.error ? <FormError error={manual.error} /> : null}
      {manual?.key === key && manual.text ? <Textarea aria-label="Copy by hand" readOnly rows={manual.text.split("\n").length} value={manual.text} onFocus={(e) => e.currentTarget.select()} /> : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={!quote} onClick={() => void copy("link")}>
          Copy link
        </Button>
        <Button type="button" disabled={!quote} onClick={() => void copy("message")}>
          Copy WhatsApp message
        </Button>
      </div>
    </div>
  );
}
