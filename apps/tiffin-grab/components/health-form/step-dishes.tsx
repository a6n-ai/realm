"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Stepper, Tabs, panelId, tabId } from "@/components/kit";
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

const IDS = "dish-delivery";

export function StepDishes({ offered, picks, onPick, onSkip }: Props) {
  const [tab, setTab] = useState(offered[0]?.delivery);
  const list = useRef<HTMLUListElement>(null);
  const refocus = useRef<string | null>(null);

  // Add and the stepper replace each other, which would drop keyboard focus to the page.
  useEffect(() => {
    if (!refocus.current) return;
    list.current?.querySelector<HTMLElement>(`[data-dish="${refocus.current}"] button:last-of-type`)?.focus();
    refocus.current = null;
  }, [picks]);

  const at = Math.max(0, offered.findIndex((x) => x.delivery === tab));
  const o = offered[at];
  if (!o) return null;
  const next = offered[at + 1];
  const chosenOf = (delivery: number) => picks.reduce((n, x) => n + (x.delivery === delivery ? x.quantity : 0), 0);
  const chosen = chosenOf(o.delivery);
  const left = o.units - chosen;

  const goNext = () => {
    setTab(next!.delivery);
    document.getElementById(tabId(IDS, String(next!.delivery)))?.focus();
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-subhead text-muted-foreground">Choose dishes for the weeks that are ready, or leave it to us.</p>
      <Tabs
        label="Delivery"
        idPrefix={IDS}
        value={String(o.delivery)}
        onChange={(id) => setTab(Number(id))}
        items={offered.map((x) => ({ id: String(x.delivery), label: `${formatDateOnly(x.date, { mode: "weekdayMd" })} · ${chosenOf(x.delivery)} of ${unitCount(x.units, "meal")}` }))}
      />
      <div role="tabpanel" id={panelId(IDS, String(o.delivery))} aria-labelledby={tabId(IDS, String(o.delivery))} className="flex flex-col gap-3">
        <ul ref={list} className="flex flex-col gap-3">
          {o.dishes.map((d) => {
            const value = picks.find((x) => x.delivery === o.delivery && x.dishId === d.publicId)?.quantity ?? 0;
            const pick = (quantity: number) => {
              if (value === 0 || quantity === 0) refocus.current = d.publicId;
              onPick(o.delivery, d.publicId, quantity);
            };
            return (
              <li key={d.publicId} className="c-glass-card flex gap-3 rounded-[20px] p-3">
                {d.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element -- staff-supplied URL from any host
                  <img src={d.photo} alt="" loading="lazy" className="size-24 shrink-0 rounded-xl object-cover" />
                ) : (
                  <div aria-hidden data-slot="dish-photo-placeholder" className="size-24 shrink-0 rounded-xl bg-muted" />
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex flex-col gap-1">
                    <h3 className="text-sm font-semibold">{d.name}</h3>
                    {d.blurb ? <p className="line-clamp-2 text-footnote text-muted-foreground">{d.blurb}</p> : null}
                  </div>
                  <div data-dish={d.publicId} className="mt-auto self-end">
                    {value > 0 ? (
                      <Stepper label={d.name} value={value} min={0} max={value + left} onChange={pick} />
                    ) : (
                      <Button aria-label={`Add ${d.name}`} disabled={left <= 0} onClick={() => pick(1)}>Add</Button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="c-glass-card flex items-center justify-between gap-3 rounded-[20px] p-3">
          <p aria-live="polite" className="text-sm font-semibold tabular-nums">{chosen} of {o.units} chosen</p>
          {next ? <Button variant="quiet" onClick={goNext}>{left > 0 ? "Choose for me" : "Next delivery"}</Button> : null}
        </div>
      </div>
      <Button variant="quiet" className="self-start" onClick={onSkip}>Skip, choose later</Button>
    </div>
  );
}
