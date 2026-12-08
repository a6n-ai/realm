"use client";

import { ChoiceGroup, SegmentOption, Stepper } from "@/components/kit";
import { cn } from "@/components/kit/cn";
import { PRESS, SOFT } from "./picked";

/** Past this, tiles stop being a quick choice (four rows of seven). */
const GRID_MAX = 28;

type Props = { label: string; noun: string; value: number; min: number; max: number; onChange: (n: number) => void };

export function MealCount({ label, noun, value, min, max, onChange }: Props) {
  const listed = max - min < GRID_MAX;
  return (
    <div className="flex flex-col gap-3">
      {listed ? (
        <ChoiceGroup label={label} value={String(value)} onChange={(n) => onChange(Number(n))} className="grid grid-cols-5 gap-2 sm:grid-cols-7">
          {Array.from({ length: max - min + 1 }, (_, i) => String(min + i)).map((n) => (
            <SegmentOption key={n} value={n} className={cn(SOFT, PRESS, "h-14 cursor-pointer rounded-2xl text-title-3 font-extrabold tabular-nums aria-checked:border-transparent aria-checked:bg-primary aria-checked:text-primary-foreground")}>
              {n}
            </SegmentOption>
          ))}
        </ChoiceGroup>
      ) : (
        <Stepper label={noun} value={value} min={min} max={max} onChange={onChange} className="self-center" />
      )}
      <p data-testid="meal-count" aria-live="polite" className="text-center text-headline font-semibold tabular-nums">{value} {noun}</p>
    </div>
  );
}
