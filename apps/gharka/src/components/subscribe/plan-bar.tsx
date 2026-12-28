import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { ChevronUp } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import type { BarLines } from "../../lib/subscribe/bar";
import type { Quote } from "../../lib/subscribe/public";
import { AnimatedTotal } from "./summary";

/** The strip along the bottom of a phone or tablet that holds the way on. */
export const BOTTOM_BAR = "max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-10 max-lg:border-t max-lg:border-border max-lg:bg-card max-lg:px-4 max-lg:pt-2 max-lg:pb-[max(0.5rem,env(safe-area-inset-bottom))] max-lg:shadow-card";

/** Phones and tablets, where the summary card is far below: the price so far, the way on, and a tap for the details. Give it a new `key` for each step so the details close. */
export function PlanBar({ lines, quote, onBack, next }: { lines: BarLines; quote: Quote | null | undefined; onBack: () => void; next?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const { what, big, sub, rows } = lines;
  const Toggle = rows.length ? "button" : "div";
  return (
    // Sticky, not fixed: it takes its own room at the end of the page, so nothing can stay hidden behind it, however tall it is.
    <div className={cn(BOTTOM_BAR, "-mx-5 max-lg:sticky max-lg:mt-auto sm:-mx-8 lg:hidden")}>
      {open && (
        <dl id={id} className="mb-2 flex flex-col gap-1 border-b border-dashed border-border pb-2 type-body-s">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="min-w-0 text-right font-medium">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="flex items-center justify-between gap-3">
        <Toggle {...(rows.length ? { type: "button" as const, "aria-expanded": open, "aria-controls": id, onClick: () => setOpen((o) => !o) } : {})} className="flex min-w-0 flex-1 flex-col text-left">
          <span className="flex items-center gap-2 type-caption text-muted-foreground max-sm:hidden">
            <span className="truncate">{what}</span>
            {rows.length ? <span className="shrink-0">{open ? "Hide" : "Details"}</span> : null}
          </span>
          <span className="flex items-center gap-1 type-title font-semibold">
            <span className="truncate tabular-nums">{big ?? <AnimatedTotal quote={quote} />}</span>
            {rows.length ? <ChevronUp aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", !open && "rotate-180")} /> : null}
          </span>
          <span className="truncate type-caption font-normal text-muted-foreground">{sub}</span>
        </Toggle>
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <Button variant="ghost" size="lg" className="h-12 rounded-full px-3 sm:px-4" onClick={onBack}>
            Back
          </Button>
          {next}
        </div>
      </div>
    </div>
  );
}
