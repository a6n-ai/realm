"use client";

import Image from "next/image";
import { Minus, Plus } from "lucide-react";
import { cn, FOCUS } from "@/components/kit/cn";
import { plate, PRESS, SOFT } from "./picked";

const SHELF_ROW = 7;
const SHELF_MAX = 28;

type Props = { label: string; noun: string; caption: string; value: number; min: number; max: number; onChange: (n: number) => void };

/** The big count with its stepper, over a fridge shelf of one slot per meal. */
export function MealCount({ label, noun, caption, value, min, max, onChange }: Props) {
  const to = (n: number) => onChange(Math.min(max, Math.max(min, n)));
  const step = cn(FOCUS, PRESS, SOFT, "grid size-12 cursor-pointer place-items-center rounded-2xl aria-disabled:cursor-not-allowed aria-disabled:opacity-40");
  const slots = Array.from({ length: max <= SHELF_MAX ? max : 0 }, (_, i) => i + 1);
  const rows = Array.from({ length: Math.ceil(slots.length / SHELF_ROW) }, (_, i) => slots.slice(i * SHELF_ROW, (i + 1) * SHELF_ROW));
  return (
    <div role="group" aria-label={label} className={cn(SOFT, "rounded-3xl px-2.5 pt-3 pb-3.5")}>
      <div className="flex items-center justify-between gap-3 px-1.5">
        <p className="min-w-0">
          <span data-testid="meal-count" aria-live="polite" className="block text-[3.25rem] leading-none font-extrabold tracking-[-0.03em] tabular-nums">{value}</span>
          <span className="text-footnote text-muted-foreground">{caption}</span>
        </p>
        <div className="flex gap-1.5">
          <button type="button" className={step} aria-label={`Decrease ${noun}`} aria-disabled={value <= min || undefined} onClick={() => to(value - 1)}>
            <Minus aria-hidden className="size-5" strokeWidth={2.5} />
          </button>
          <button type="button" className={step} aria-label={`Increase ${noun}`} aria-disabled={value >= max || undefined} onClick={() => to(value + 1)}>
            <Plus aria-hidden className="size-5" strokeWidth={2.5} />
          </button>
        </div>
      </div>
      {rows.length ? (
        // A picture of the count: the stepper above does the same for keyboard and screen readers.
        <div aria-hidden="true" className="mt-3">
          <div data-testid="fridge-shelf" className="flex flex-col gap-2">
            {rows.map((row) => (
              <div key={row[0]} className="grid grid-cols-7 gap-1">
                {row.map((n) => (
                  <button key={n} type="button" tabIndex={-1} onClick={() => to(n)} className={cn(PRESS, "relative aspect-square cursor-pointer overflow-hidden rounded-xl bg-(--primary-wash)")}>
                    {n <= value ? (
                      <Image src={plate(n - 1)} alt="" fill sizes="(min-width: 640px) 96px, 48px" className="object-cover transition-[transform,opacity] duration-200 ease-soft starting:scale-50 starting:opacity-0 motion-reduce:transition-none" />
                    ) : null}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <p className="mt-3 px-1.5 text-footnote font-medium text-(--primary-text)">Tap a slot to fill up to it</p>
        </div>
      ) : null}
    </div>
  );
}
