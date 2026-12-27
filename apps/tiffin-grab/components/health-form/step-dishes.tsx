"use client";

import { useEffect, useRef, useState } from "react";
import { Dices, Plus } from "lucide-react";
import { Button, Sheet, Stepper, Tabs, panelId, tabId } from "@/components/kit";
import { cn } from "@/components/kit/cn";
import { formatDateOnly } from "@/lib/format/datetime";
import type { dishDeliveries } from "@/lib/health-form/meal-form";
import { unitCount, type DraftDishPick } from "@/lib/orders/ordering";
import { SOFT } from "./picked";

type Offered = ReturnType<typeof dishDeliveries>;

type Props = {
  offered: Offered;
  picks: readonly DraftDishPick[];
  onPick: (delivery: number, dishId: string, quantity: number) => void;
  onSkip: () => void;
  unit?: string;
};

const IDS = "dish-delivery";
const TABS = "gap-2 pb-1 [&>[role=tab]]:relative [&>[role=tab]]:min-h-14 [&>[role=tab]]:min-w-[calc(50%-0.25rem)] [&>[role=tab]]:grow [&>[role=tab]]:rounded-2xl [&>[role=tab]]:px-3 [&>[role=tab]]:py-1.5 [&>[role=tab]]:text-left [&>[aria-selected=false]]:!bg-card [&>[aria-selected=true]]:!bg-primary [&>[aria-selected=true]]:!text-primary-foreground";
const PILL = "w-full justify-between !bg-primary text-primary-foreground [--ring:var(--primary-foreground)] [&>button:active]:!bg-(--primary-hover)";

export function StepDishes({ offered, picks, onPick, onSkip, unit = "meal" }: Props) {
  const [tab, setTab] = useState(offered[0]?.delivery);
  const [info, setInfo] = useState<string | null>(null);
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
  const tray = picks.flatMap((x) => (x.delivery === o.delivery ? Array<string>(x.quantity).fill(x.dishId) : []));

  const goNext = () => {
    setTab(next!.delivery);
    document.getElementById(tabId(IDS, String(next!.delivery)))?.focus();
  };

  return (
    <div className="flex flex-col gap-3">
      <Tabs
        label="Delivery"
        idPrefix={IDS}
        className={TABS}
        value={String(o.delivery)}
        onChange={(id) => setTab(Number(id))}
        items={offered.map((x) => ({
          id: String(x.delivery),
          label: (
            <>
              <span className="block font-extrabold">{formatDateOnly(x.date, { mode: "weekdayMd" })}</span>
              {" "}
              <span className="sr-only">·</span>
              {" "}
              <span className="block text-footnote font-medium tabular-nums">{chosenOf(x.delivery)} of {unitCount(x.units, unit)}</span>
            </>
          ),
        }))}
      />
      <div role="tabpanel" id={panelId(IDS, String(o.delivery))} aria-labelledby={tabId(IDS, String(o.delivery))} className="flex flex-col gap-3">
        <div className="flex items-center gap-2.5 rounded-3xl bg-(--primary-wash) p-2.5">
          <div data-slot="dish-tray" aria-hidden="true" className="flex min-w-0 flex-1 flex-wrap gap-1.5">
            {Array.from({ length: o.units }, (_, i) => {
              const id = tray[i];
              const photo = o.dishes.find((d) => d.publicId === id)?.photo;
              return (
                <span key={i} data-filled={id ? true : undefined} className={cn("size-10 overflow-hidden rounded-xl", id ? "bg-primary" : "bg-card")}>
                  {photo ? (
                    // eslint-disable-next-line @next/next/no-img-element -- staff-supplied URL from any host
                    <img src={photo} alt="" className="size-full object-cover transition-[transform,opacity] duration-200 ease-soft starting:scale-50 starting:opacity-0 motion-reduce:transition-none" />
                  ) : null}
                </span>
              );
            })}
          </div>
          {next ? (
            <Button variant="quiet" className="shrink-0 !rounded-full !bg-card" onClick={goNext}>
              {left > 0 ? <><Dices aria-hidden className="size-4" />Choose for me</> : "Next delivery"}
            </Button>
          ) : null}
        </div>
        <p aria-live="polite" className="px-0.5 text-subhead font-semibold tabular-nums">
          {chosen} of {o.units} chosen{" "}
          <span className="ml-1 text-headline font-bold text-(--primary-text)">{left > 0 ? `${left} to go` : "all set"}</span>
        </p>
        <ul ref={list} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {o.dishes.map((d) => {
            const value = picks.find((x) => x.delivery === o.delivery && x.dishId === d.publicId)?.quantity ?? 0;
            const pick = (quantity: number) => {
              if (value === 0 || quantity === 0) refocus.current = d.publicId;
              onPick(o.delivery, d.publicId, quantity);
            };
            return (
              <li key={d.publicId} className={cn(SOFT, "flex min-w-0 flex-col overflow-hidden rounded-3xl", value > 0 && "bg-(--hg-field) dark:bg-(--primary-wash)")}>
                <div className="relative">
                  {d.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element -- staff-supplied URL from any host
                    <img src={d.photo} alt="" loading="lazy" className="aspect-[6/5] w-full object-cover" />
                  ) : (
                    <div aria-hidden data-slot="dish-photo-placeholder" className="aspect-[6/5] w-full bg-muted" />
                  )}
                  <div data-dish={d.publicId} className="absolute inset-x-2 bottom-2 flex justify-end">
                    {value > 0 ? (
                      <Stepper label={d.name} value={value} min={0} max={value + left} onChange={pick} className={PILL} />
                    ) : (
                      <Button aria-label={`Add ${d.name}`} disabled={left <= 0} onClick={() => pick(1)} className="!size-11 !min-h-11 !rounded-full !bg-(--hg-accent-fill) !p-0 !text-(--hg-ink) shadow-md aria-disabled:!bg-card aria-disabled:!text-muted-foreground">
                        <Plus aria-hidden className="size-5" strokeWidth={2.5} />
                      </Button>
                    )}
                  </div>
                </div>
                <button type="button" onClick={() => setInfo(d.publicId)} className="flex flex-1 flex-col gap-1 p-2.5 text-left transition-colors hover:bg-(--primary-wash) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                  <h3 className="text-subhead leading-tight font-bold break-words">{d.name}</h3>
                  {d.blurb ? <p className="line-clamp-2 text-footnote text-muted-foreground">{d.blurb}</p> : null}
                  {d.facts.map((line) => <p key={line} className="text-footnote font-medium">{line}</p>)}
                  <span className="mt-auto pt-1 text-caption1 font-semibold text-(--primary-text) underline underline-offset-2">Click to learn more</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <DishInfo dish={o.dishes.find((d) => d.publicId === info)} onClose={() => setInfo(null)} />
      <p className="text-footnote text-muted-foreground">Choose dishes for the weeks that are ready, or leave it to us.</p>
      <Button variant="quiet" className="self-start" onClick={onSkip}>Skip, choose later</Button>
    </div>
  );
}

function DishInfo({ dish, onClose }: { dish: Offered[number]["dishes"][number] | undefined; onClose: () => void }) {
  return (
    <Sheet bottom open={!!dish} onClose={onClose} title={dish?.name ?? ""}>
      {dish ? (
        <div className="flex flex-col gap-3">
          {dish.photo ? (
            // eslint-disable-next-line @next/next/no-img-element -- staff-supplied URL from any host
            <img src={dish.photo} alt="" className="aspect-[6/5] w-full rounded-3xl object-cover" />
          ) : null}
          {dish.blurb ? <p className="text-body text-muted-foreground">{dish.blurb}</p> : null}
          {dish.facts.map((line) => <p key={line} className="text-subhead font-medium">{line}</p>)}
        </div>
      ) : null}
    </Sheet>
  );
}
