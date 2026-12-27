import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Sheet, SheetContent, SheetTitle } from "@foundry/ui/sheet";
import { ChevronRight } from "lucide-react";
import type { Profile } from "../../lib/subscribe/customer";
import { formatAed } from "../../lib/plan-builder";
import { FOCUS } from "./plan/day-strip";
import { type PricedQuote, PriceBreakdown, savedAed, type SummaryRow, totalText } from "./summary";
import { useSheet, useSheetSide } from "./use-sheet";

export const addressText = (a: NonNullable<Profile["address"]>) => [a.building, a.street, a.area, a.emirate].filter(Boolean).join(", ");

/** Phones and tablets: the order on one tappable card, with everything else about it in a sheet, so the payment step fits one screen. */
export function OrderGlance({ order, profile, quote, onEdit }: { order: { name: string; line: string; rows: SummaryRow[] }; profile: Profile; quote: PricedQuote | null | undefined; onEdit: () => void }) {
  const details = useSheet();
  const side = useSheetSide();
  const address = addressText(profile.address!);
  const saved = quote ? savedAed(quote) : 0;
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => details.show(true)} className={cn(FOCUS, "flex w-full items-center gap-3 rounded-2xl border border-border bg-card p-4 text-left transition-colors hover:border-brand/40 lg:hidden")}>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="type-caption font-semibold text-muted-foreground">Your order</span>
          <span className="type-label font-semibold">{order.name}</span>
          <span className="truncate type-caption text-muted-foreground">{order.line}</span>
          <span className="truncate type-caption text-muted-foreground">To {address}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <span className="type-title font-bold tabular-nums">{totalText(quote)}</span>
          {saved > 0 ? <span className="rounded-full bg-tint px-2 py-0.5 type-caption font-semibold text-brand tabular-nums">Saved {formatAed(saved)}</span> : null}
        </span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
      <Sheet side={side} open={details.open} onOpenChange={(open) => (open ? undefined : details.hide())}>
        <SheetContent className="gap-0 overflow-y-auto p-5 max-md:max-h-[85dvh] max-md:rounded-t-[1.75rem]">
          <SheetTitle className="type-h3 font-bold">Your order</SheetTitle>
          <p className="type-label font-semibold">{order.name}</p>
          <p className="type-body-s text-muted-foreground">{order.line}</p>
          <dl className="mt-4 flex flex-col gap-2 border-t border-border pt-4 type-body-s">
            {order.rows.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="min-w-0 text-right font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          {quote ? (
            <div className="mt-4 border-t border-border pt-4">
              <PriceBreakdown quote={quote} />
            </div>
          ) : null}
          <div className="mt-4 flex flex-col border-t border-border pt-4 type-body-s">
            <p className="type-label font-semibold">Deliver to {profile.name}</p>
            <p className="text-muted-foreground">{address}</p>
            <p className="text-muted-foreground">{profile.phone}</p>
            <Button variant="link" className="h-11 self-start px-0" onClick={onEdit}>
              Change address
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
