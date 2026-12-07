"use client";

import { Button, Stepper } from "@/components/kit";
import { formatDateOnly } from "@/lib/format/datetime";
import type { dishDeliveries } from "@/lib/health-form/meal-form";
import { unitCount, type DraftDishPick } from "@/lib/orders/ordering";

type Offered = ReturnType<typeof dishDeliveries>;

type Props = {
  offered: Offered;
  picks: readonly DraftDishPick[];
  onPick: (delivery: number, dishId: string, quantity: number) => void;
  onSkip: () => void;
};

export function StepDishes({ offered, picks, onPick, onSkip }: Props) {
  return (
    <div className="flex flex-col gap-6">
      <p className="text-subhead text-muted-foreground">Choose dishes for the weeks that are ready, or leave it to us.</p>
      {offered.map((o) => {
        const mine = picks.filter((x) => x.delivery === o.delivery);
        const left = o.units - mine.reduce((n, x) => n + x.quantity, 0);
        return (
          <section key={o.delivery} className="flex flex-col gap-3">
            <h3 className="text-subhead font-semibold">{`${formatDateOnly(o.date, { mode: "weekdayLong" })}, ${formatDateOnly(o.date, { mode: "short" })} - ${unitCount(o.units, "meal")}`}</h3>
            <ul className="c-glass-card flex flex-col gap-3 rounded-[20px] p-4">
              {o.dishes.map((d) => {
                const value = mine.find((x) => x.dishId === d.publicId)?.quantity ?? 0;
                return (
                  <li key={d.publicId} className="flex items-center justify-between gap-3">
                    <span className="min-w-0 text-sm font-medium">{d.name}</span>
                    <Stepper label={d.name} value={value} min={0} max={value + left} onChange={(q) => onPick(o.delivery, d.publicId, q)} />
                  </li>
                );
              })}
            </ul>
            {left > 0 ? <p className="text-footnote text-muted-foreground">We&apos;ll choose {left} for you</p> : null}
          </section>
        );
      })}
      <Button variant="quiet" className="self-start" onClick={onSkip}>Skip, choose later</Button>
    </div>
  );
}
