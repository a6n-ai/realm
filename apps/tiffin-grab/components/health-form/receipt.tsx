"use client";

import { useFormatMoney } from "@/components/app-currency";
import { cn } from "@/components/kit/cn";
import { unitCount } from "@/lib/orders/ordering";
import type { PricingResult } from "@/lib/pricing";

function Row({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <li className={cn("flex items-end gap-2", tone)}>
      <span className="min-w-0">{label}</span>
      <span aria-hidden className="mb-1 min-w-4 flex-1 border-b-2 border-dotted border-foreground/25" />
      <span className="font-semibold tabular-nums">{value}</span>
    </li>
  );
}

/** The running receipt: the server quote's lines and total, nothing added up here. Without a quote it names the meals only. */
export function Receipt({ result, plan, className }: { result: PricingResult | null; plan: string; className?: string }) {
  const money = useFormatMoney();
  return (
    <section aria-label="Receipt" className={cn("hg-tear rounded-t-3xl bg-(--primary-wash) px-4 pt-3.5 pb-6 text-sm", className)}>
      <h3 className="mb-2 text-subhead font-semibold text-(--primary-text)">So far</h3>
      {result ? (
        <>
          <ul className="flex flex-col gap-1.5">
            {result.lineItems.map((li) => <Row key={li.label} label={li.label} value={money(li.amount)} />)}
            {result.adjustments.map((d) => <Row key={d.label} label={d.label} value={`−${money(d.amount)}`} tone="text-(--primary-text)" />)}
            {result.adjustments.length || result.taxLines?.length ? <Row label="Subtotal" value={money(result.subtotal)} /> : null}
            {(result.taxLines ?? []).map((t) => <Row key={t.name} label={`${t.name} (${t.ratePct}%)`} value={money(t.amount)} />)}
          </ul>
          <p className="mt-3 flex items-baseline justify-between gap-2 border-t-2 border-foreground pt-2.5">
            <span className="font-semibold">{unitCount(result.tiffinCount, "meal")} in all</span>
            <span className="text-title-2 font-extrabold tabular-nums">{money(result.total)}</span>
          </p>
        </>
      ) : (
        <>
          <p className="font-semibold">{plan}</p>
          <p className="mt-1 text-muted-foreground">Your price shows here once your delivery days are set.</p>
        </>
      )}
    </section>
  );
}
