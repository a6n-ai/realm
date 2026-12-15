import { cn } from "@foundry/ui/cn";
import { Photo } from "../photo";
import { Check } from "lucide-react";
import { useId, useRef } from "react";
import { isValidPick, type MealTime, pickHint, pickKey } from "../../lib/orders/meal-pick";
import { plateWidth } from "../../lib/portion-sizes/pick";
import { type Sky, skyOf } from "../../lib/subscribe/sky";

// Painted skies, so each meal time reads as its part of the day. They are pictures, not theme colours.
const SKIES: Record<Sky, { top: string; bottom: string; orb: string; word: string }> = {
  dawn: { top: "#ee9a9c", bottom: "#fde9c2", orb: "#ff9d5c", word: "Early morning" },
  morning: { top: "#8ac5ea", bottom: "#eaf6e8", orb: "#ffd84f", word: "Morning" },
  noon: { top: "#3f97d8", bottom: "#cfeafa", orb: "#ffcb1f", word: "Midday" },
  dusk: { top: "#62549c", bottom: "#f9b473", orb: "#ffb347", word: "Evening" },
  night: { top: "#0d1530", bottom: "#41528a", orb: "#f6f0d4", word: "Night" },
};

/** A small painted sky with the meal's sun, or a crescent moon at night. */
function SkyTile({ sky, on }: { sky: Sky; on: boolean }) {
  const { top, bottom, orb } = SKIES[sky];
  return (
    <span aria-hidden data-meal-sky className={cn("relative size-9 shrink-0 overflow-hidden rounded-lg transition-[filter] duration-200 motion-reduce:transition-none sm:size-13 sm:rounded-xl", on ? "" : "saturate-50")} style={{ backgroundImage: `linear-gradient(${top}, ${bottom})` }}>
      <i
        className="absolute right-1.5 top-1.5 block rounded-full sm:right-2 sm:top-2"
        style={sky === "night" ? { width: "55%", height: "55%", boxShadow: `inset -6px 4px 0 0 ${orb}` } : { width: "45%", height: "45%", background: orb, boxShadow: `0 0 10px 3px ${orb}88` }}
      />
    </span>
  );
}

// A meal that cannot come off says so: the row turns red and shakes, the rule under the list turns red, the phone buzzes.
function refuse(row: Element | null, hint: Element | null) {
  navigator.vibrate?.([40, 60, 40]); // iOS Safari has no vibrate
  const red = { borderColor: "var(--destructive)", color: "var(--destructive)" };
  row?.animate([{ ...red, offset: 0.15 }, { ...red, offset: 0.7 }], 700);
  hint?.animate([{ color: "var(--destructive)", offset: 0.15 }, { color: "var(--destructive)", offset: 0.7 }], 1200);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  row?.animate({ translate: ["0", "-6px", "6px", "-4px", "4px", "0"] }, 400);
}

/** One row per meal time, in order. The whole row is the tap target. */
export function MealToggles({ times, value, onChange }: { times: MealTime[]; value: string; onChange: (meals: string) => void }) {
  const hint = useId();
  const hintRef = useRef<HTMLParagraphElement>(null);
  const picked = value.split(",");
  const skies = times.map((_, i) => skyOf(times, i));
  const dayLine = `linear-gradient(to right, ${skies.map((sky, i) => `${SKIES[sky].top} ${((i + 0.5) / skies.length) * 100}%`).join(", ")})`;
  return (
    <div className="flex flex-col gap-2 sm:gap-3">
      <div role="group" aria-label="Meals" data-meals className="grid gap-1.5 sm:gap-2">
        {times.map((t, i) => {
          const on = picked.includes(t.key);
          const next = on ? picked.filter((key) => key !== t.key) : [...picked, t.key];
          const locked = !isValidPick(times, next);
          const sky = skies[i]!;
          return (
            <button
              key={t.key}
              type="button"
              aria-pressed={on}
              aria-disabled={locked || undefined}
              aria-describedby={locked ? hint : undefined}
              onClick={(e) => (locked ? refuse(e.currentTarget, hintRef.current) : onChange(pickKey(times, next)))}
              className={cn(
                "flex min-h-12 w-full items-center gap-3 rounded-2xl border bg-card py-1.5 pr-3 pl-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none aria-disabled:cursor-not-allowed sm:gap-4 sm:py-2 sm:pr-4 sm:pl-2",
                on ? "border-brand bg-brand/10 ring-1 ring-brand" : "border-border hover:border-ink/40",
              )}
            >
              <SkyTile sky={sky} on={on} />
              <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 sm:flex-col sm:gap-0">
                <span className="type-label font-semibold sm:type-title">{t.label}</span>
                <span className="type-caption text-muted-foreground">{SKIES[sky].word}</span>
              </span>
              <span aria-hidden data-meal-check className={cn("grid size-6 shrink-0 place-items-center rounded-full border-2 transition-colors motion-reduce:transition-none sm:size-7", on ? "border-brand bg-brand text-brand-foreground" : "border-ink/25 text-transparent")}>
                <Check className="size-3.5 sm:size-4" strokeWidth={3} />
              </span>
            </button>
          );
        })}
      </div>
      {times.length > 1 && (
        <div aria-hidden data-meal-day className="mt-3 flex flex-col gap-1.5 max-sm:hidden">
          <div className="relative h-2.5 rounded-full" style={{ backgroundImage: dayLine }}>
            {times.map((t, i) => picked.includes(t.key) && <span key={t.key} className="absolute -top-0.75 size-4 rounded-full border-[3px] border-brand bg-card" style={{ left: `calc(${((i + 0.5) / times.length) * 100}% - 0.5rem)` }} />)}
          </div>
          <div className="flex justify-between type-caption text-muted-foreground">
            <span>Dawn</span>
            <span>Night</span>
          </div>
        </div>
      )}
      <p id={hint} ref={hintRef} className="type-body-s text-muted-foreground sm:text-center">
        {pickHint(times)}
      </p>
    </div>
  );
}

type PortionOption = { id: string; label: string; kcal: string; scale: number };

/** Plates that grow with the portion: the chosen one settles, the others step back. */
export function PortionPlates({ value, options, tile, onChange }: { value: string; options: PortionOption[]; tile?: string; onChange: (id: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Portion" className="grid gap-2 sm:flex sm:flex-wrap sm:justify-center sm:gap-3" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => {
        const on = o.id === value;
        const width = plateWidth(o.scale);
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            data-portion
            onClick={() => onChange(o.id)}
            className={cn(
              "flex min-h-11 flex-col items-center justify-end gap-0.5 rounded-xl px-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:min-w-24 sm:gap-1.5",
              // Phones: three equal buttons, no plate picture.
              "max-sm:justify-center max-sm:border max-sm:py-1.5",
              on ? "max-sm:border-ink max-sm:bg-ink max-sm:text-cream" : "max-sm:border-border max-sm:bg-card",
            )}
          >
            <span className="grid h-28 place-items-end max-sm:hidden">
              {tile ? (
                <Photo src={tile} alt="" width={width} height={width} style={{ width }} className={cn("aspect-square transition-[scale,opacity] duration-300 ease-(--ease-soft) motion-reduce:transition-none", on ? "opacity-100" : "scale-90 opacity-60")} />
              ) : (
                <span aria-hidden style={{ width }} className="aspect-square rounded-full bg-cream" />
              )}
            </span>
            <span className={cn("rounded-full type-label font-medium transition-colors sm:px-3 sm:py-1", on ? "sm:bg-ink sm:text-cream" : "text-foreground")}>{o.label}</span>
            {o.kcal && <span className={cn("type-caption", on ? "text-muted-foreground max-sm:text-cream/80" : "text-muted-foreground")}>{o.kcal} kcal</span>}
          </button>
        );
      })}
    </div>
  );
}
