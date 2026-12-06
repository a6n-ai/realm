"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { Truck } from "lucide-react";
import { useFormatMoney } from "@/components/app-currency";
import { HealthWordmark } from "@/components/brand-logo";
import { BottomBar, Button, buttonClass, Notice, Reason, Sheet, Skeleton } from "@/components/kit";
import { ModeSwitch } from "@/components/customer/shell/mode-switch";
import { Invoice } from "@/components/wizard/invoice";
import { ModeNotOpen } from "@/components/wizard/mode-not-open";
import { selectablePlans } from "@/components/wizard/plan-filter";
import { CHECKOUT_STEPS, Progress } from "@/components/wizard/progress";
import { SubscribeChrome } from "@/components/wizard/subscribe-chrome";
import type { HealthStep } from "@/lib/health-form/meal-form";
import { unitCount } from "@/lib/orders/ordering";
import { wizardSession } from "@/lib/wizard/session";
import { StepDelivery } from "./step-delivery";
import { StepMeals } from "./step-meals";
import { useHealthForm, type HealthFormProps } from "./use-health-form";

const HEADING: Record<HealthStep, string> = { meals: "Choose your meal", delivery: "When should we deliver?", dishes: "Pick your first week" };
const LABEL: Record<HealthStep, string> = { meals: "Meals", delivery: "Schedule", dishes: "Dishes" };

/** A mode with no plan says so, and never lists the other mode's plans. Checked before the hooks run. */
export function HealthForm(p: HealthFormProps) {
  if (!selectablePlans(p.catalog).length) {
    return (
      <ModeNotOpen title="No Health plans are open right now">
        <Link href="/subscribe?mode=tiffin" className={buttonClass({ variant: "outline" })}>See Indian plans</Link>
      </ModeNotOpen>
    );
  }
  return <HealthBuilder {...p} />;
}

function HealthBuilder(p: HealthFormProps) {
  const f = useHealthForm(p);
  const money = useFormatMoney();
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const reduce = useReducedMotion();
  const [seen, setSeen] = useState(f.step);
  const [sign, setSign] = useState(1);
  if (seen !== f.step) {
    setSeen(f.step);
    setSign(f.step > seen ? 1 : -1);
  }
  const mounted = useRef(false);
  useEffect(() => {
    if (mounted.current) window.scrollTo({ top: 0 });
    mounted.current = true;
  }, [f.step]);

  const current = f.steps[f.step]!;
  const labels = f.steps.map((x) => LABEL[x]);
  const slide = reduce ? 0 : 24;
  const spring = reduce ? { duration: 0.15 } : { type: "spring" as const, visualDuration: 0.25, bounce: 0 };
  const note = f.reason ?? (f.result ? `${unitCount(f.result.tiffinCount, "meal")} · ${money(f.result.total)}` : undefined);

  return (
    <div className="order-flow pb-[calc(var(--bottom-bar-h,7rem)+1rem)] sm:pb-6">
      <SubscribeChrome
        closeHref={p.closeHref}
        onBack={f.goBack}
        stepTag={LABEL[current]}
        brand={<Link href={p.closeHref} aria-label="HealthGrab home"><HealthWordmark className="text-title-3" /></Link>}
      />
      <Progress steps={CHECKOUT_STEPS} current={0} planParts={labels.length} planAt={f.step} planNames={labels} />

      {f.step === 0 && p.modes.length > 1 ? (
        <div className="mb-6 flex justify-end">
          <ModeSwitch mode={p.rules.template} options={p.modes} onPick={() => wizardSession.clearDraft()} />
        </div>
      ) : null}

      <AnimatePresence mode="popLayout" initial={false} custom={sign}>
        <m.div
          key={f.step}
          custom={sign}
          initial={{ opacity: 0, x: slide * sign }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -slide * sign }}
          transition={spring}
        >
          <h2 className="mb-6 text-large-title leading-[1.06] font-bold tracking-[-0.03em] text-balance">{HEADING[current]}</h2>
          {current === "meals" && <StepMeals f={f} p={p} />}
          {current === "delivery" && <StepDelivery f={f} p={p} />}
        </m.div>
      </AnimatePresence>

      <div className="mt-6 flex flex-col gap-2">
        {f.s.mealSizeId === "" ? (
          <Reason>Pick a meal size to see your price.</Reason>
        ) : f.priceState.error ? (
          <Notice tone="error">
            <span className="flex flex-wrap items-center gap-2">
              We could not load the price.
              <Button variant="quiet" onClick={f.retryPrice}>Retry</Button>
            </span>
          </Notice>
        ) : f.result ? (
          <button type="button" onClick={() => setInvoiceOpen(true)} className="w-fit text-footnote font-semibold text-primary underline-offset-4 hover:underline">Price details</button>
        ) : f.priceState.loading ? (
          <Skeleton className="h-6 w-40" />
        ) : null}
      </div>

      {p.freeDelivery && f.step === 0 ? (
        <ul className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-footnote text-muted-foreground" aria-label="Why customers stay">
          <li className="flex items-center gap-1"><Truck aria-hidden className="size-3.5" />Free delivery</li>
        </ul>
      ) : null}

      <Sheet bottom open={invoiceOpen && f.result != null} onClose={() => setInvoiceOpen(false)} title="Price summary">
        {f.result && <div className="flex flex-col gap-3 pb-3"><Invoice result={f.result} /></div>}
      </Sheet>

      <BottomBar note={note} className="sm:sticky sm:mt-6 sm:px-0">
        <Button variant="quiet" size="lg" className="w-28 shrink-0" onClick={f.goBack}>Back</Button>
        {f.step < f.steps.length - 1 ? (
          <Button variant="primary" size="lg" className="flex-1" disabled={f.reason !== null} onClick={f.goNext}>Next</Button>
        ) : null}
      </BottomBar>
    </div>
  );
}
